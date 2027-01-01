import { _electron as electron, expect, type ElectronApplication, type Locator, type Page } from '@playwright/test';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs';

const DESKTOP_DIR = path.resolve(__dirname, '..');

/**
 * Draws WebGL on the processor. A CI runner or a virtual display has no graphics
 * card, and Chromium no longer falls back to software by itself, so without this
 * no map library can draw there and a test of the map proves nothing.
 */
export const SOFTWARE_WEBGL = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] as const;

export interface LaunchedApp {
  app: ElectronApplication;
  page: Page;
  /** Renderer errors collected across the whole session (TDZ / uncaught throws). */
  pageErrors: Error[];
  /** Per-run userData dir so OPFS/native storage starts clean and is isolated. */
  userDataDir: string;
}

/**
 * Launch the real Electron app (main.js) in a throwaway userData dir, return the
 * main window page, and start collecting renderer `pageerror`s. A non-empty
 * `pageErrors` after a navigation means the renderer threw uncaught — exactly
 * the "white screen on mount" class (e.g. a temporal-dead-zone ReferenceError)
 * that unit tests can't see in the packaged app.
 *
 * Requires the start page and both tools to be built (served via the app:// protocol). Pass extra
 * CLI/env if a test needs to seed a competition before the window opens.
 *
 * `extraArgs` are Chromium switches for this run, such as SOFTWARE_WEBGL.
 */
export async function launchApp(extraArgs: readonly string[] = []): Promise<LaunchedApp> {
  const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-e2e-'));
  const app = await electron.launch({
    args: [...extraArgs, '.', `--user-data-dir=${userDataDir}`],
    cwd: DESKTOP_DIR,
    env: { ...process.env, AIRQ_E2E: '1' },
  });
  const page = await app.firstWindow();
  const pageErrors: Error[] = [];
  page.on('pageerror', (err) => pageErrors.push(err));
  // Suppress the first-run onboarding tours so they can't cover the UI and flake
  // the deterministic tests. Runs in every page (incl. each sub-app origin)
  // before app code, so the auto-start gate sees the flags already set.
  //
  // Every version of each key is set, not just the current one: the tour keys
  // are deliberately bumped (`…onboarding.v3`) whenever the tour changes
  // materially so returning users see it once, and a bump that forgot to update
  // this list would silently un-suppress the tour and flake every spec here.
  await page.addInitScript(() => {
    const keys = [
      'airq.mapCorridors.onboarding.v1',
      'airq.mapCorridors.onboarding.v3',
      'airq.photoHelper.onboarding.v1',
    ];
    try {
      for (const key of keys) window.localStorage.setItem(key, 'e2e');
    } catch {
      /* storage unavailable — nothing to suppress */
    }
  });
  // The init script applies to future loads; reload home so it also takes effect
  // on the page that is already open.
  await page.reload();
  await page.waitForLoadState('domcontentloaded');
  return { app, page, pageErrors, userDataDir };
}

/**
 * Wait until the start page shows its content: the open competition, or the form of
 * the first visit. The bar alone is there while the list is still loading.
 */
export async function expectStartPage(page: Page): Promise<void> {
  await expect(page.locator('[data-step="home"]')).toBeVisible();
  await expect(page.locator('[data-card="map"], main form').first()).toBeVisible();
}

/** Navigate the main window to a sub-app via the same IPC the start page uses. */
export async function navigateToApp(
  page: Page,
  appName: 'photo-helper' | 'map-corridors' | 'home',
  competitionId?: string,
): Promise<void> {
  // The main process does `loadURL('app://<appName>/index.html')` on the SAME
  // BrowserWindow, so we must wait for the URL to actually change — a bare
  // `waitForLoadState` resolves immediately on the already-loaded current page.
  const navigated = page.waitForURL((url) => url.toString().includes(`/${appName}/`), { timeout: 30_000 });
  await page.evaluate(
    ([name, id]) => {
      const api = (window as unknown as {
        electronAPI?: { navigateToApp?: (a: string, c?: string) => void };
      }).electronAPI;
      api?.navigateToApp?.(name as string, id as string | undefined);
    },
    [appName, competitionId] as const,
  ).catch((e: Error) => {
    // The page this runs in is the one being left. When the next one is quick, it is
    // gone before the call returns, which is success; `navigated` decides.
    if (!e.message.includes('Execution context was destroyed')) throw e;
  });
  await navigated;
  await page.waitForLoadState('domcontentloaded');
}

export async function closeApp(launched: LaunchedApp): Promise<void> {
  await launched.app.close();
  try {
    fs.rmSync(launched.userDataDir, { recursive: true, force: true });
  } catch {
    /* best-effort cleanup */
  }
}

/**
 * Choose files for the map. The app takes none until the stored competition is open, and keeps
 * the field disabled meanwhile. Nobody can click it then, but `setInputFiles` does not ask, and
 * the files were lost on a slow computer (CI, 2027-01-01).
 */
export async function chooseMapFiles(page: Page, files: string | string[]): Promise<void> {
  const field = page.locator('input[type="file"]');
  await expect(field).toBeEnabled();
  await field.setInputFiles(files);
}

/**
 * The button which prints the map, wherever it is now: in the row of tools, or under
 * "More" when the row has no room for it. The row measures itself, so the place depends
 * on the window and on how many base maps there are to choose from (a Mapbox token adds some).
 */
export async function findPrintMap(page: Page): Promise<Locator> {
  const print = page.getByRole('button', { name: 'Print Map' });
  const more = page.getByRole('button', { name: 'More', exact: true });
  // Only a loaded course can be printed; before that "More" would be opened in vain.
  await expect(page.getByRole('button', { name: 'Edit course' })).toBeVisible();
  await expect(print.or(more).first()).toBeVisible();
  if (!(await print.isVisible())) await more.click();
  await expect(print).toBeVisible();
  return print;
}
