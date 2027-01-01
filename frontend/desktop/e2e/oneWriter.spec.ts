import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { expect, test } from '@playwright/test';
import { closeApp, expectStartPage, launchApp, navigateToApp } from './electronApp';

// 2026-12-29: two running copies wrote over each other's work (STO-11), and the Photo
// Editor rewrote the list of competitions next to the main process (STO-10).

test('a second start ends by itself and leaves one window', async () => {
  const launched = await launchApp();
  try {
    await expectStartPage(launched.page);
    await launched.app.evaluate(({ app }) => {
      const global = globalThis as unknown as { secondStarts: number };
      global.secondStarts = 0;
      app.on('second-instance', () => { global.secondStarts++; });
    });
    const binary = await launched.app.evaluate(() => process.execPath);

    // Resolves when the process ends; a copy that keeps running fails by the timeout.
    const args = [path.resolve(__dirname, '..'), `--user-data-dir=${launched.userDataDir}`];
    await new Promise<void>((resolve, reject) => {
      execFile(binary, args, { env: { ...process.env, AIRQ_E2E: '1' }, timeout: 30_000 }, (error) => (error ? reject(error) : resolve()));
    });

    await expect.poll(() => launched.app.evaluate(() => (globalThis as unknown as { secondStarts: number }).secondStarts)).toBe(1);
    expect(launched.app.windows()).toHaveLength(1);
    await expectStartPage(launched.page);
  } finally {
    await closeApp(launched);
  }
});

test('a save in the Photo Editor reaches the list without rewriting it', async () => {
  const launched = await launchApp();
  try {
    const { page, userDataDir } = launched;
    await expectStartPage(page);
    const id = await page.evaluate(async () => {
      const { competitions } = (window as unknown as { electronAPI: { competitions: Record<string, (...a: unknown[]) => Promise<{ id: string }>> } }).electronAPI;
      return (await competitions.create('Jeden zapisovatel', undefined, 'precision')).id;
    });
    const listed = () => JSON.parse(fs.readFileSync(path.join(userDataDir, 'photo-sessions', 'competitions-index.json'), 'utf8'))
      .competitions.find((c: { id: string }) => c.id === id);
    await navigateToApp(page, 'photo-helper', id);
    // Until then the sheet says that it is working and takes no files (2026-12-30).
    await expect(page.getByText('Klikněte, nebo sem přetáhněte fotky').first()).toBeVisible();
    // Not the inputs above the sheets: those add candidates.
    await page.locator('[data-tour="sheets"] input[type="file"]').first().setInputFiles({
      name: 'foto.png', mimeType: 'image/png',
      buffer: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64'),
    });
    await expect.poll(() => listed().photoCount).toBe(1);
    expect(listed()).toMatchObject({ name: 'Jeden zapisovatel', discipline: 'precision' });
    expect(launched.pageErrors).toEqual([]);
  } finally {
    await closeApp(launched);
  }
});
