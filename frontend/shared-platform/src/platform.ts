/**
 * The few things several pages do differently in the browser and in the Windows app.
 * What only one page needs stays in that page, next to its reason.
 */
import type { ToolName } from './bridge';

/** The page runs in the Windows app; otherwise on the web. */
export const isWindowsApp = (): boolean =>
  typeof window !== 'undefined' && window.electronAPI?.isElectron === true;

/**
 * Leave for the start page. This tears the page down, so with a competition open the
 * caller must have dealt with unsaved work first. Resolves false when the main process
 * refuses: the page stays, and whatever the caller has stopped for the way has to go on. The
 * reason is in the log. Never rejects.
 */
export async function goToStart(): Promise<boolean> {
  try {
    if (window.electronAPI) await window.electronAPI.goHome();
    else window.location.href = '/';
    return true;
  } catch (error) {
    console.error('Failed to open the start page:', error);
    return false;
  }
}

/**
 * Leave for a tool with the competition it should open. Unsaved work is the caller's
 * concern, as in `goToStart`. Rejects when the main process refuses.
 *
 * WHY the address carries the discipline and not only the competition: the tools read
 * numbered or lettered photo labels, and whether a second answer sheet is printed, from
 * `?discipline=`. In the Windows app the main process puts it there from its own list of
 * competitions; the web has nothing in between, so this is the only place that can.
 * Without it a precision competition got letters and an answer sheet too many.
 *
 * WHY `URLSearchParams`: it encodes the id, so an id with `&`, `#` or `?` cannot split
 * the address or bring a discipline of its own.
 */
export async function openTool(
  tool: ToolName,
  open: { competitionId: string | null; discipline: string | null },
): Promise<void> {
  if (window.electronAPI) {
    await window.electronAPI.navigateToApp(tool, open.competitionId);
    return;
  }
  const query = new URLSearchParams();
  if (open.competitionId) query.set('competitionId', open.competitionId);
  if (open.discipline) query.set('discipline', open.discipline);
  window.location.href = `/${tool}/?${query}`;
}

/**
 * How long the address of a download exists. Revoked at once, Safari may abort it; a big
 * file may need longer to start.
 */
const DOWNLOAD_STARTS_MS = 1000;

/** Give a file to the browser as an ordinary download. */
export function downloadBlob(blob: Blob, fileName: string, startsWithinMs = DOWNLOAD_STARTS_MS): void {
  const url = URL.createObjectURL(blob);
  const link = Object.assign(document.createElement('a'), { href: url, download: fileName });
  // A click that reached the page would close its open messages, as a click elsewhere does.
  link.addEventListener('click', (event) => event.stopPropagation());
  document.body.append(link); // Firefox ignores a click on a link outside the page
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), startsWithinMs);
}

/** Where the wish "open the backup on the start page" waits while one page is replaced by the other. */
const BACKUP_ASKED = 'airq.backup-asked';
/** Longer than any save before leaving; shorter than a visit the user has forgotten about. */
const BACKUP_ASKED_FOR_MS = 2 * 60 * 1000;

/**
 * Whether this build offers the backup to Google Drive. Decided when the app is built
 * (scripts/build-web.sh, the Windows build), because the map and the editor only show a
 * menu item for it and know nothing about Google themselves.
 */
export function offersDriveBackup(
  env: Record<string, unknown> | undefined = (import.meta as { env?: Record<string, unknown> }).env,
): boolean {
  return env?.VITE_DRIVE_BACKUP === '1';
}

/**
 * Call before leaving for the start page: it then opens the backup of the open
 * competition at once. Kept in the tab (on the web) or in the main process (Windows,
 * where every page has a store of its own), and never in the address, which must not
 * say anything about a competition. Does nothing where it cannot be kept.
 */
export async function askForBackup(now: number = Date.now()): Promise<void> {
  try {
    if (window.electronAPI) await window.electronAPI.drive.askForBackup();
    else window.sessionStorage.setItem(BACKUP_ASKED, String(now));
  } catch {
    // The user lands on the start page, where the button is one click away.
  }
}

/** Whether a page has just asked for the backup; asking once forgets it. Never rejects. */
export async function takeBackupRequest(now: number = Date.now()): Promise<boolean> {
  try {
    if (window.electronAPI) return (await window.electronAPI.drive.takeBackupRequest()) === true;
    const asked = Number(window.sessionStorage.getItem(BACKUP_ASKED));
    window.sessionStorage.removeItem(BACKUP_ASKED);
    return Number.isFinite(asked) && asked > 0 && now - asked >= 0 && now - asked < BACKUP_ASKED_FOR_MS;
  } catch {
    return false;
  }
}
