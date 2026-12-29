import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import { handOver, readArchive, SAMPLE_NAME, savedBy } from '../../shared-project-file/e2e/support/archive';
import { closeApp, expectStartPage, launchApp, navigateToApp, type LaunchedApp } from './electronApp';

// A whole competition in one file (2026-12-29) in the real app: the page, the bridge and
// the main process. Only the two native windows are answered here, no test can click them.

/** Answer the next native windows: the file to open, and where to save. Records the offer. */
const answer = ({ app }: LaunchedApp, answers: { open?: string; save?: string }) => app.evaluate(({ dialog }, { open, save }) => {
  const seen = globalThis as unknown as { offered: string[] };
  seen.offered = [];
  const reply = (chosen: string | undefined) => async (...args: unknown[]) => {
    seen.offered.push(String((args.at(-1) as { defaultPath?: string }).defaultPath));
    return { canceled: !chosen, filePath: chosen, filePaths: chosen ? [chosen] : [] };
  };
  Object.assign(dialog, { showOpenDialog: reply(open), showSaveDialog: reply(save) });
}, answers);
const offered = ({ app }: LaunchedApp) => app.evaluate(() => (globalThis as unknown as { offered: string[] }).offered);

const dialogOf = (page: Page) => page.locator('[data-project-dialog]');
const act = (page: Page, action: string) => dialogOf(page).locator(`[data-action="${action}"]`).click();
const stored = (launched: LaunchedApp, ...parts: string[]) => path.join(launched.userDataDir, 'photo-sessions', ...parts);
/** The stored list; a clean start has none yet. */
const index = (launched: LaunchedApp) => {
  const file = stored(launched, 'competitions-index.json');
  return fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : { activeCompetitionId: null, competitions: [] };
};
/** Open a file from the start page and wait until its competition is shown. */
async function openFile(launched: LaunchedApp, file: string, name: string) {
  await answer(launched, { open: file });
  await launched.page.getByRole('button', { name: 'Otevřít ze souboru' }).click();
  await expect(launched.page.getByRole('heading', { level: 1 })).toHaveText(name);
}

let launched: LaunchedApp;
test.beforeEach(async () => {
  launched = await launchApp();
  await expectStartPage(launched.page);
});
test.afterEach(async () => {
  expect(launched.pageErrors).toEqual([]);
  await closeApp(launched);
});

test('a file saved on the web opens in the library and is saved back equal', async () => {
  const { page, userDataDir } = launched;
  const before = index(launched).competitions.length;
  await openFile(launched, savedBy('web'), SAMPLE_NAME);
  const { activeCompetitionId, competitions } = index(launched);
  expect(competitions).toHaveLength(before + 1); // nothing was replaced
  expect(competitions.find((c: { id: string }) => c.id === activeCompetitionId)).toMatchObject({ name: SAMPLE_NAME, discipline: 'rally' });
  expect(JSON.parse(fs.readFileSync(stored(launched, 'opening-projects.json'), 'utf8')).ids).toEqual([]);

  const target = path.join(userDataDir, 'zpět.zip');
  await answer(launched, { save: target });
  await page.locator('main').getByRole('button', { name: 'Uložit do souboru' }).first().click();
  await act(page, 'write');
  await expect(dialogOf(page)).toContainText('Soutěž je uložená v souboru „zpět.zip“');
  expect((await offered(launched))[0]).toMatch(/Rallye „Žďár“ 1-2 -finále \d{4}-\d\d-\d\d\.zip$/);
  const saved = await readArchive(target);
  expect(saved).toEqual(await readArchive(savedBy('web')));
  handOver('windows', target);
  expect(fs.readdirSync(userDataDir).filter((name) => name.includes('.tmp'))).toEqual([]);

  await act(page, 'cancel');
  await expect(dialogOf(page)).toHaveCount(0);
});

test('every row of the library can be saved, a closed window changes nothing', async () => {
  const { page, userDataDir } = launched;
  await openFile(launched, savedBy('web'), SAMPLE_NAME);
  await openFile(launched, savedBy('windows'), `${SAMPLE_NAME} (2)`);
  await answer(launched, {});
  await page.getByRole('button', { name: `Uložit soutěž ${SAMPLE_NAME} do souboru` }).click();
  await act(page, 'write');
  await expect(dialogOf(page)).toContainText('Soubor je připravený'); // back, not an error
  const target = path.join(userDataDir, 'řádek.zip');
  await answer(launched, { save: target });
  await act(page, 'write');
  await expect(dialogOf(page)).toContainText('Soutěž je uložená');
  expect((await readArchive(target)).name).toBe(SAMPLE_NAME);
});

test('both apps save from their menu', async () => {
  const { page, userDataDir } = launched;
  await openFile(launched, savedBy('web'), SAMPLE_NAME);
  const id = index(launched).activeCompetitionId;
  for (const app of ['photo-helper', 'map-corridors'] as const) {
    await navigateToApp(page, app, id);
    const target = path.join(userDataDir, `${app}.zip`);
    await answer(launched, { save: target });
    await page.getByRole('button', { name: 'Nabídka soutěže' }).click();
    await page.getByRole('menuitem', { name: 'Uložit soutěž do souboru' }).click();
    await act(page, 'write');
    await expect(dialogOf(page)).toContainText('Soutěž je uložená');
    const { photos, route } = await readArchive(target);
    const original = await readArchive(savedBy('web'));
    expect({ photos, route }).toEqual({ photos: original.photos, route: original.route });
  }
});

// Review of 2026-12-29: Ctrl+R left a file as big as the competition next to the target.
test('reloading the page in the middle of a save leaves nothing behind', async () => {
  const { app, page, userDataDir } = launched;
  const folder = path.join(userDataDir, 'cíl');
  fs.mkdirSync(folder);
  await answer(launched, { save: path.join(folder, 'velký.zip') });
  await page.evaluate(async () => {
    interface Files { startSave(name: string, size: number, id: string): Promise<{ token: string }>; writePart(token: string, bytes: Uint8Array): Promise<unknown> }
    const { projectFile } = (window as unknown as { electronAPI: { projectFile: Files } }).electronAPI;
    const { token } = await projectFile.startSave('a.zip', 100, 'comp-x');
    await projectFile.writePart(token, new Uint8Array(50));
  });
  expect(fs.readdirSync(folder)).toEqual([expect.stringContaining('.airq-tmp')]);
  // What the menu does.
  await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].webContents.reload());
  await expect.poll(() => fs.readdirSync(folder)).toEqual([]);
  await expectStartPage(page);
});

test('a damaged file and a place without room are explained, and leave nothing', async () => {
  const { page, userDataDir } = launched;
  const damaged = path.join(userDataDir, 'poškozený.zip');
  const bytes = fs.readFileSync(savedBy('web'));
  fs.writeFileSync(damaged, bytes.subarray(0, bytes.length - 2000));
  const before = index(launched);
  await answer(launched, { open: damaged });
  await page.getByRole('button', { name: 'Otevřít ze souboru' }).click();
  await expect(dialogOf(page).locator('[data-action="cancel"]')).toHaveText('Zavřít');
  await act(page, 'cancel');
  expect(index(launched)).toEqual(before);

  await openFile(launched, savedBy('web'), SAMPLE_NAME);
  await launched.app.evaluate(() => {
    const files = process.getBuiltinModule('node:fs');
    files.promises.statfs = (async () => ({ bavail: 1, bsize: 4096 })) as unknown as typeof files.promises.statfs;
  });
  const target = path.join(userDataDir, 'plný.zip');
  await answer(launched, { save: target });
  await page.locator('main').getByRole('button', { name: 'Uložit do souboru' }).first().click();
  await act(page, 'write');
  await expect(dialogOf(page)).toContainText('Na zvoleném disku není dost místa');
  await expect(dialogOf(page)).toContainText('volných je');
  expect(fs.existsSync(target)).toBe(false);
});
