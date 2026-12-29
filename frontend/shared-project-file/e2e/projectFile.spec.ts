import { execFileSync } from 'node:child_process';
import { expect, test, type Page } from '@playwright/test';
import { precision, rally } from '../__tests__/support/competitions';

const ID = rally().entry.id;

/** Open the page and wait until the package is loaded. */
async function visit(page: Page): Promise<void> {
  await page.goto('/');
  await page.waitForFunction(() => 'projectFile' in window);
}

/** Save the rally through a real download; returns the path of the file. */
async function saveToDisk(page: Page, path: string): Promise<void> {
  const [download, result] = await Promise.all([
    page.waitForEvent('download'),
    page.evaluate((id) => window.projectFile.save(id), ID),
  ]);
  expect(result).toMatchObject({ status: 'saved', photoCount: 7, photoProblems: [], leftBehind: [] });
  expect(download.suggestedFilename()).toMatch(/^Rallye „Žďár“ 1-2 -finále \d{4}-\d\d-\d\d\.zip$/);
  await download.saveAs(path);
}

const allFiles = (page: Page) => page.evaluate(() => window.projectFile.allFiles());

/** Files of one competition, by their path inside its folder. */
const inFolder = (files: Record<string, unknown>, id: string) =>
  Object.fromEntries(Object.entries(files).flatMap(([name, content]) =>
    (name.startsWith(`competitions/${id}/`) ? [[name.slice(`competitions/${id}/`.length), content]] : [])));

const photosOf = (files: Record<string, unknown>) =>
  Object.fromEntries(Object.entries(files).filter(([name]) => name.startsWith('photos/') && !name.includes('orphan')));

test('saves to disk, other programs read it, and another browser opens it', async ({ page, browser }, info) => {
  await visit(page);
  await page.evaluate(() => window.projectFile.storeBoth());
  const file = info.outputPath('saved.zip');
  await saveToDisk(page, file);
  expect(execFileSync('unzip', ['-t', file], { encoding: 'utf8' })).toContain('No errors detected');

  // Unpacked and packed again, with compression and a folder around it.
  const again = info.outputPath('again.zip');
  execFileSync('python3', ['-I', '-c', [
    'import sys, zipfile',
    'a, b = zipfile.ZipFile(sys.argv[1]), zipfile.ZipFile(sys.argv[2], "w", zipfile.ZIP_DEFLATED)',
    'assert a.testzip() is None',
    '[b.writestr("Závod/" + n, a.read(n)) for n in a.namelist()]',
    'b.close()',
  ].join('\n'), file, again]);

  const original = await allFiles(page);
  for (const path of [file, again]) {
    const context = await browser.newContext({ baseURL: info.project.use.baseURL });
    const other = await context.newPage();
    await visit(other);
    await other.setInputFiles('#file', path);
    const result = await other.evaluate(() => window.projectFile.open());
    expect(result).toMatchObject({ status: 'opened', competition: { name: rally().entry.name, discipline: 'rally', photoCount: 2 } });
    const id = (result as { competition: { id: string } }).competition.id;

    // After a reload, so that what is compared really was stored.
    await other.reload();
    await visit(other);
    const files = await allFiles(other);
    expect(photosOf(inFolder(files, id))).toEqual(photosOf(inFolder(original, ID)));
    expect(files['competitions-index.json']).toMatchObject({ activeCompetitionId: id, competitions: [{ id }] });
    expect(inFolder(files, id)['corridors/session.json']).toMatchObject({ geojson: rally().map!.geojson, id });
    await context.close();
  }
});

test('a cancel in the middle leaves what was there', async ({ page }, info) => {
  await visit(page);
  await page.evaluate(() => window.projectFile.storeBoth());
  const file = info.outputPath('saved.zip');
  await saveToDisk(page, file);
  const before = await allFiles(page);

  await page.setInputFiles('#file', file);
  expect(await page.evaluate(() => window.projectFile.open({ cancelAt: 3 }))).toMatchObject({ status: 'cancelled', cleanedUp: true });
  const { 'opening-projects.json': note, ...after } = await allFiles(page);
  expect(after).toEqual(before);
  expect(note).toEqual({ ids: [] });
});

test('a page closed in the middle is cleaned up at the next start', async ({ page }, info) => {
  await visit(page);
  await page.evaluate(() => window.projectFile.storeBoth());
  const file = info.outputPath('saved.zip');
  await saveToDisk(page, file);
  const before = await allFiles(page);

  await page.setInputFiles('#file', file);
  // Reloaded as soon as the first photos are written, with no chance to clean up.
  await page.evaluate(() => {
    const save = FileSystemWritableFileStream.prototype.close;
    let written = 0;
    FileSystemWritableFileStream.prototype.close = async function close(this: FileSystemWritableFileStream) {
      await save.call(this);
      if (++written === 4) {
        location.reload();
        await new Promise(() => {});
      }
    };
    void window.projectFile.open();
  });
  await page.waitForFunction(() => 'projectFile' in window && performance.getEntriesByType('navigation')[0].toJSON().type === 'reload');
  expect(Object.keys(await allFiles(page)).length).toBeGreaterThan(Object.keys(before).length);
  expect(await page.evaluate(() => window.projectFile.cleanUp())).toBe(1);
  const { 'opening-projects.json': note, ...after } = await allFiles(page);
  expect(after).toEqual(before);
  expect(note).toEqual({ ids: [] });
  expect(before).toHaveProperty([`competitions/${precision().entry.id}/session.json`]);
});

// The browser data are gone, the user opens the backup, and a second start page is opened
// meanwhile. It took the half-written folder into the list for good (2026-12-29).
for (const end of ['cancel', 'finish', 'crash'] as const) {
  test(`a second page loads the empty list during the writing, then: ${end}`, async ({ page, browser }, info) => {
    await visit(page);
    await page.evaluate(() => window.projectFile.storeBoth());
    const path = info.outputPath('saved.zip');
    await saveToDisk(page, path);

    const context = await browser.newContext({ baseURL: info.project.use.baseURL });
    const [first, second] = [await context.newPage(), await context.newPage()];
    await visit(first);
    await visit(second);
    await first.setInputFiles('#file', path);
    // Stops before the sixth file (the note and four photos are written) until told to go on.
    const opening = first.evaluate((cancelAt) => {
      const save = FileSystemWritableFileStream.prototype.close;
      let written = 0;
      const wait = new Promise<void>((resolve) => Object.assign(window, { goOn: resolve }));
      FileSystemWritableFileStream.prototype.close = async function close(this: FileSystemWritableFileStream) {
        if (++written === 6) { Object.assign(window, { stopped: true }); await wait; }
        await save.call(this);
      };
      return window.projectFile.open({ cancelAt });
    }, end === 'cancel' ? 5 : undefined).catch(() => null); // the page is closed in one of the cases
    await first.waitForFunction(() => 'stopped' in window);

    const started = Date.now();
    expect(await second.evaluate(() => window.projectFile.cleanUp())).toBe(0);
    expect(Date.now() - started).toBeLessThan(4000); // one second, not until the first page is done
    expect(await second.evaluate(() => window.projectFile.list())).toEqual([]); // not half of one

    if (end === 'crash') {
      await first.close();
      // At once: the browser frees the lock of a closed page only a moment later.
      expect(await second.evaluate(() => window.projectFile.cleanUp())).toBe(1);
    } else {
      await first.evaluate(() => (window as unknown as { goOn(): void }).goOn());
      expect(await opening).toMatchObject(end === 'cancel' ? { status: 'cancelled', cleanedUp: true } : { status: 'opened' });
      expect(await second.evaluate(() => window.projectFile.cleanUp())).toBe(0);
    }
    const listed = await second.evaluate(() => window.projectFile.list());
    const stored = Object.keys(await allFiles(second)).filter((name) => name.startsWith('competitions/'));
    if (end === 'finish') {
      expect(listed).toMatchObject([{ name: rally().entry.name, discipline: 'rally', photoCount: 2 }]);
      expect(stored.filter((name) => name.includes('/photos/'))).toHaveLength(7);
    } else {
      expect(listed).toEqual([]);
      expect(stored).toEqual([]);
    }
    await context.close();
  });
}
