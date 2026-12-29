import { withSessionLock, type SafeReadStorage } from '@airq/shared-storage';
import { storedLayoutMode, type LayoutMode } from '../contexts/LayoutModeContext';
import type { Competition } from '../types/competition';

/**
 * Put the layout into the stored session, and nothing else: no `version`, no date and no
 * report to the list. Nobody has edited the competition, and by those the start page tells
 * what was worked on last and what is old enough to offer for deletion.
 */
async function storeLayout(storage: SafeReadStorage, id: string, layoutMode: LayoutMode): Promise<void> {
  const { root } = await storage.init();
  const dir = await storage.getDirectoryHandle(await storage.getDirectoryHandle(root, 'competitions'), id);
  await withSessionLock(id, async () => {
    const stored = await storage.readJSONResult<Record<string, unknown>>(dir, 'session.json');
    if (stored.status !== 'ok' || !stored.data || typeof stored.data !== 'object') return;
    await storage.writeJSON(dir, 'session.json', { ...stored.data, layoutMode });
  });
}

/**
 * Give a competition the layout it is shown and printed in, when its session does not say.
 *
 * WHY: the layout of such a competition came from the settings of this browser. Only the
 * editor knows them (on Windows not even the start page and the map do), so a competition
 * saved to a file there could not say in which layout its sheets are (2026-12-29).
 *
 * Returns the competition with the layout. Never rejects: a layout that was not stored is
 * stored with the next change, because it is in the session now.
 */
export async function withRememberedLayout(storage: SafeReadStorage, competition: Competition): Promise<Competition> {
  const { layoutMode: known } = competition.session;
  if (known === 'landscape' || known === 'portrait') return competition;
  const layoutMode = storedLayoutMode();
  try {
    await storeLayout(storage, competition.id, layoutMode);
  } catch (error) {
    console.warn('The layout was not stored with the competition:', error);
  }
  return { ...competition, session: { ...competition.session, layoutMode } };
}
