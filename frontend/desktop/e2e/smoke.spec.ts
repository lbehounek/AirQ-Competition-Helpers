import { test, expect } from '@playwright/test';
import { launchApp, navigateToApp, closeApp, expectStartPage, type LaunchedApp } from './electronApp';

// Smoke: the real packaged renderer must MOUNT each surface without an uncaught
// error. This is the end-to-end guard for the "white screen on send to editor"
// class (a temporal-dead-zone ReferenceError) — the unit-level render smoke
// tests catch it per component, this catches it in the actual Electron build,
// including the app:// protocol + bundling that minified `t` into `dt`.

let launched: LaunchedApp;

test.beforeEach(async () => {
  launched = await launchApp();
});

test.afterEach(async () => {
  await closeApp(launched);
});

test('start page loads without a renderer error', async () => {
  const { page, pageErrors } = launched;
  await expectStartPage(page);
  expect(pageErrors, `renderer threw: ${pageErrors.map((e) => e.message).join('; ')}`).toEqual([]);
});

test('Photo Helper mounts without a temporal-dead-zone / uncaught error', async () => {
  const { page, pageErrors } = launched;
  await navigateToApp(page, 'photo-helper');
  // A mounted React app renders SOMETHING into #root; a TDZ crash leaves it blank.
  await expect(page.locator('#root')).not.toBeEmpty();
  // Zero uncaught renderer errors — this is the white-screen guard.
  expect(pageErrors, `Photo Helper threw: ${pageErrors.map((e) => e.message).join('; ')}`).toEqual([]);
});

test('Map Corridors mounts without a temporal-dead-zone / uncaught error', async () => {
  const { page, pageErrors } = launched;
  await navigateToApp(page, 'map-corridors');
  await expect(page.locator('#root')).not.toBeEmpty();
  expect(pageErrors, `Map Corridors threw: ${pageErrors.map((e) => e.message).join('; ')}`).toEqual([]);
});

test('round-trip home → editor → map → home stays error-free', async () => {
  const { page, pageErrors } = launched;
  await navigateToApp(page, 'photo-helper');
  await expect(page.locator('#root')).not.toBeEmpty();
  await navigateToApp(page, 'map-corridors');
  await expect(page.locator('#root')).not.toBeEmpty();
  await navigateToApp(page, 'home');
  await expectStartPage(page);
  expect(pageErrors, `navigation threw: ${pageErrors.map((e) => e.message).join('; ')}`).toEqual([]);
});

// 2026-12-28: the start page is the built `landing` app; before, it was a source file
// in desktop/. This drives it from the first form to the map and back to the library.
test('a competition is created, opened and found again on the start page', async () => {
  const { page, pageErrors } = launched;
  for (const name of ['E2E one', 'E2E two']) {
    await expectStartPage(page);
    if (!(await page.locator('main form').isVisible())) await page.locator('main [data-action="new"]').click();
    await page.locator('main form input').first().fill(name);
    // One click is enough: the folder is optional and no native window opens.
    await page.locator('main form button[type="submit"]').click();
    await page.waitForURL(/map-corridors.*competitionId=/);
    await expect(page.locator('#root')).not.toBeEmpty();
    await navigateToApp(page, 'home');
  }
  await expect(page.locator('main h1')).toHaveText('E2E two');
  const first = page.locator('[data-library] [data-competition]', { hasText: 'E2E one' });
  await first.locator('button').first().click();
  await expect(page.locator('main h1')).toHaveText('E2E one');
  await page.locator('[data-card="editor"]').click();
  await page.waitForURL(/photo-helper.*competitionId=/);
  expect(pageErrors, `threw: ${pageErrors.map((e) => e.message).join('; ')}`).toEqual([]);
});
