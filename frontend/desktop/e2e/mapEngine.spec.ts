import { test, expect, type Page } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import sharp from 'sharp';
import { SOFTWARE_WEBGL, launchApp, navigateToApp, closeApp, type LaunchedApp } from './electronApp';

// The map library of the desktop build, in the real window (bug of 2026-12-29).
//
// Without a Mapbox token the map stayed blank although the Esri tiles arrived:
// Mapbox GL JS draws nothing at all without one. Every request answered 200, the
// app mounted and no error was thrown, so only the PIXELS show whether it works.
//
// No test here needs the internet. Every tile request is answered with one plain
// colour that neither the app nor a map library uses, every other request fails.

const ROUTE_KML = path.resolve(__dirname, 'fixtures/route.kml');
const TILE_COLOUR = { r: 214, g: 40, b: 170 };
const COMPETITION = 'e2e-map-engine';
/** Only has to be present. Nothing here asks Mapbox whether it is valid. */
const FAKE_TOKEN = 'pk.e2e-not-a-real-token';

let launched: LaunchedApp;
let tile: Buffer;
let tilesServed: number;

/** Share of pixels (0 to 1) that have the colour of the test tile. */
async function tileShare(image: Buffer): Promise<number> {
  const { data, info } = await sharp(image).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  let hits = 0;
  for (let i = 0; i < data.length; i += info.channels) {
    const off = Math.abs(data[i] - TILE_COLOUR.r) + Math.abs(data[i + 1] - TILE_COLOUR.g) + Math.abs(data[i + 2] - TILE_COLOUR.b);
    if (off <= 12) hits++;
  }
  return hits / (info.width * info.height);
}

/** Wait until the map on screen really shows tiles, by looking at a picture of it. */
async function expectTilesDrawn(page: Page): Promise<void> {
  const map = page.locator('.maplibregl-map, .mapboxgl-map');
  await expect(map).toBeVisible();
  await expect
    .poll(async () => tileShare(await map.screenshot()), {
      message: 'share of the map covered by the test tile',
      timeout: 20_000,
    })
    .toBeGreaterThan(0.8);
}

/** Store a setting through the bridge, as the settings dialog does. */
async function setConfig(page: Page, key: string, value: string): Promise<void> {
  await page.evaluate(
    ([k, v]) => (window as unknown as { electronAPI: { setConfig: (k: string, v: string) => Promise<unknown> } })
      .electronAPI.setConfig(k, v),
    [key, value] as const,
  );
}

test.beforeAll(async () => {
  tile = await sharp({ create: { width: 256, height: 256, channels: 3, background: TILE_COLOUR } }).png().toBuffer();
});

test.beforeEach(async () => {
  launched = await launchApp(SOFTWARE_WEBGL);
  tilesServed = 0;
  await launched.page.route(/^https?:/, async (route) => {
    if (!route.request().url().includes('arcgisonline.com')) return route.abort();
    tilesServed++;
    // The tile server is another origin, so the library may read the image only with this header.
    return route.fulfill({ contentType: 'image/png', headers: { 'access-control-allow-origin': '*' }, body: tile });
  });
  await setConfig(launched.page, 'locale', 'en');
});

test.afterEach(async () => {
  await closeApp(launched);
});

test('without a Mapbox token the map tiles are drawn, not only downloaded', async () => {
  const { page, pageErrors } = launched;
  const consoleErrors: string[] = [];
  page.on('console', (message) => { if (message.type() === 'error') consoleErrors.push(message.text()); });

  await navigateToApp(page, 'map-corridors', COMPETITION);
  await expect.poll(() => tilesServed).toBeGreaterThan(0);
  await expectTilesDrawn(page);

  expect(consoleErrors.filter((text) => /access token/i.test(text))).toEqual([]);
  expect(pageErrors.map((e) => e.message)).toEqual([]);
});

test('a competition saved with a Mapbox style is shown and printed with Esri', async () => {
  test.slow(); // two maps drawn by the processor
  const { app, page, userDataDir, pageErrors } = launched;
  await navigateToApp(page, 'map-corridors', COMPETITION);
  await page.locator('input[type="file"]').setInputFiles(ROUTE_KML);
  const print = page.getByRole('button', { name: 'Print Map' });
  await expect(print).toBeVisible();
  await navigateToApp(page, 'home');

  // As if it had been chosen on a computer that has a token.
  const sessionFile = path.join(userDataDir, 'photo-sessions', 'competitions', COMPETITION, 'corridors', 'session.json');
  const session = JSON.parse(fs.readFileSync(sessionFile, 'utf8'));
  fs.writeFileSync(sessionFile, JSON.stringify({ ...session, mapStyleId: 'mapbox-satellite' }));

  await navigateToApp(page, 'map-corridors', COMPETITION);
  await expect(print).toBeVisible();
  await expectTilesDrawn(page);

  // The print is a second map outside the screen, read back from its canvas. The
  // native save dialog cannot be clicked, so the main process answers it.
  // It is drawn at a quarter of the size, which the app then scales to the A4 it
  // asked for: without a graphics card a full A4 takes most of a minute, and then
  // Chromium resets the graphics process.
  await page.evaluate(() => {
    const append = document.body.appendChild.bind(document.body);
    document.body.appendChild = <T extends Node>(node: T): T => {
      if (node instanceof HTMLElement && node.style.left === '-9999px') {
        for (const side of ['width', 'height'] as const) node.style[side] = `${parseInt(node.style[side], 10) / 4}px`;
      }
      return append(node);
    };
  });
  const png = path.join(userDataDir, 'print.png');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, png);
  await print.click();
  await expect.poll(() => fs.existsSync(png), { timeout: 45_000 }).toBe(true);
  const { width, height } = await sharp(png).metadata();
  expect([width, height].sort()).toEqual([2480, 3508]);
  expect(await tileShare(fs.readFileSync(png))).toBeGreaterThan(0.8);
  expect(pageErrors.map((e) => e.message)).toEqual([]);
});

test('a graphics card that gives up while the print is loading is reported at once', async () => {
  const { app, page, userDataDir, pageErrors } = launched;
  await navigateToApp(page, 'map-corridors', COMPETITION);
  await page.locator('input[type="file"]').setInputFiles(ROUTE_KML);
  const print = page.getByRole('button', { name: 'Print Map' });
  await expect(print).toBeVisible();
  await expectTilesDrawn(page);

  // Take the context away from the print map as soon as it has a canvas, which is
  // long before its style and tiles are ready.
  await page.evaluate(() => {
    const append = document.body.appendChild.bind(document.body);
    document.body.appendChild = <T extends Node>(node: T): T => {
      if (node instanceof HTMLElement && node.style.left === '-9999px') {
        queueMicrotask(() => {
          node.querySelector('canvas')!.getContext('webgl2')!.getExtension('WEBGL_lose_context')!.loseContext();
        });
      }
      return append(node);
    };
  });
  const png = path.join(userDataDir, 'lost.png');
  await app.evaluate(({ dialog }, filePath) => {
    dialog.showSaveDialog = async () => ({ canceled: false, filePath });
  }, png);

  // It used to end after 15 s with "Map style load timed out" (2026-12-29).
  const alert = page.waitForEvent('dialog', { timeout: 10_000 });
  // Not awaited: the click does not return while the message is open.
  const clicked = print.click();
  const message = await alert;
  expect(message.message()).toContain('the graphics card did not keep up');
  await message.accept();
  await clicked;
  expect(fs.existsSync(png)).toBe(false);
  expect(pageErrors.map((e) => e.message)).toEqual([]);
});

test('a saved token is announced, and after the reload the map uses Mapbox GL', async () => {
  const { app, page, pageErrors } = launched;
  await navigateToApp(page, 'map-corridors', COMPETITION);
  await page.locator('input[type="file"]').setInputFiles(ROUTE_KML);
  await expect(page.locator('.maplibregl-map')).toBeVisible();

  // The way of the user: the Settings menu, the window it opens, Save.
  const opened = app.waitForEvent('window');
  await app.evaluate(({ Menu }) => {
    const items = Menu.getApplicationMenu()!.items.flatMap((menu) => menu.submenu?.items ?? []);
    items.find((item) => item.label.startsWith('Mapbox'))!.click();
  });
  const dialog = await opened;
  await dialog.locator('#token').fill(FAKE_TOKEN);
  await dialog.locator('#btn-save').click();

  // Nothing is taken away from the user before he agrees.
  const notice = page.getByTestId('map-token-notice');
  await expect(notice).toBeVisible();
  await expectTilesDrawn(page);

  await notice.getByRole('button').click();
  await expect(page.locator('.mapboxgl-map')).toBeVisible();
  await expect(page.locator('.maplibregl-map')).toHaveCount(0);
  await expect(notice).toHaveCount(0);
  // The route was saved before the reload.
  await expect(page.getByRole('button', { name: 'Print Map' })).toBeVisible();
  // Mapbox GL draws nothing with a made-up token, but its canvas can be read back
  // for the print. This is the setting the printed map depends on.
  const readable = await page.locator('.mapboxgl-canvas').evaluate((canvas) =>
    (canvas as HTMLCanvasElement).getContext('webgl2')?.getContextAttributes()?.preserveDrawingBuffer);
  expect(readable).toBe(true);
  expect(pageErrors.map((e) => e.message)).toEqual([]);
});
