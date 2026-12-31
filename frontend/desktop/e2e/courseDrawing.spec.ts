import { test, expect } from '@playwright/test';
import { SOFTWARE_WEBGL, launchApp, navigateToApp, closeApp, type LaunchedApp } from './electronApp';
import { button, chooseWay, drawFourPoints, map, row } from '../../map-corridors/e2e/support/drawing';

// Drawing a course in the Windows app without the internet (2026-12-30): the map data and
// the airspace are inside the app, only the base map is missing, and the app says so.

const COMPETITION = 'e2e-course-drawing';
let launched: LaunchedApp;

test.beforeEach(async () => {
  launched = await launchApp(SOFTWARE_WEBGL);
  await launched.page.route(/^https?:/, (route) => route.abort());
  await launched.page.evaluate(() => (window as unknown as { electronAPI: { setConfig: (k: string, v: string) => Promise<unknown> } })
    .electronAPI.setConfig('locale', 'cz'));
});
test.afterEach(async () => { await closeApp(launched); });

test('offline: a course along a road is drawn, used and still there after a restart of the page', async () => {
  const { page, pageErrors } = launched;
  await navigateToApp(page, 'map-corridors', COMPETITION);
  await drawFourPoints(page);
  await expect(page.getByText(/^Mapový podklad se nenačetl/)).toBeVisible();
  await chooseWay(page, 'SP → TP 1', /^Silnice/);
  await expect(row(page, 'SP → TP 1')).toContainText('Bez koridoru');
  // The search runs beside the page here, too (2026-12-31).
  expect(page.workers().some((worker) => /^app:.*\/legSearch\.worker-/.test(worker.url()))).toBe(true);
  // Airspace comes from the disk as well: nothing says that it is missing.
  await button(page, 'Letecké prostory').click();
  await expect(page.getByRole('dialog', { name: 'Letecké prostory' })).toContainText(/Letecké prostory k \d/);
  await page.keyboard.press('Escape');

  await button(page, 'Použít trať').click();
  await expect(page.locator('[data-tour="draw"]')).toHaveText('Upravit trať');
  await page.reload();
  await page.locator('[data-tour="draw"]').click();
  await expect(map(page)).toBeVisible();
  await expect(row(page, 'SP → TP 1')).toContainText('Silnice');
  expect(pageErrors).toEqual([]);
});
