import { initStorage, type SafeReadStorage } from '@airq/shared-storage';
// By path, not as `@airq/competitions`: see TECH_DEBT #22.
import { withOpenedHere } from '../../../competitions/src/openedHere';
import type { CompetitionsIndex } from '../types/competition';

const COMPETITIONS_INDEX_FILE = 'competitions-index.json';

/**
 * Stands for "no competition yet": the editor is about to create the first one.
 * It gets its own lock with the first write (see `claim` in competitionTab.ts).
 */
export const NEW_COMPETITION = 'new';

/** The competition opened when the address names none: the active one, else the first. */
export const defaultCompetition = <T extends { id: string }>(
  index: { competitions: T[]; activeCompetitionId: string | null },
): T | undefined =>
  index.competitions.find(c => c.id === index.activeCompetitionId) ?? index.competitions[0];

/**
 * Id of the competition the editor is going to open, asked before the editor
 * starts so that its tab can be locked. Only reads. Never rejects: whatever goes
 * wrong here goes wrong again in the editor, which has a screen for it.
 *
 * It has to choose as the editor's list does (`createWebList`), which includes a competition
 * opened in this tab only. Otherwise the tab would hold the lock of another one.
 */
export async function competitionToOpen(
  search: string,
  storage?: SafeReadStorage,
): Promise<string> {
  const fromUrl = new URLSearchParams(search).get('competitionId');
  if (fromUrl) return fromUrl;
  try {
    const store = storage ?? await initStorage();
    const { root } = await store.init();
    const index = await store.readJSON<CompetitionsIndex>(root, COMPETITIONS_INDEX_FILE);
    return (index && defaultCompetition(withOpenedHere(index))?.id) || NEW_COMPETITION;
  } catch {
    return NEW_COMPETITION;
  }
}
