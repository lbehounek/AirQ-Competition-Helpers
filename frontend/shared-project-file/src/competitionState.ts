/**
 * Is a competition still the one the user has decided about?
 *
 * WHY: on the web an opened file takes the place of the open competition, which is then
 * deleted. Between the question and the deletion minutes can pass, and another tab can
 * put a day's work into the competition meanwhile (review of 2026-12-29).
 */
import type { DirectoryHandle, SafeReadStorage, TabApp } from '@airq/shared-storage';
import { COMPETITIONS_DIR, CORRIDORS_DIR, SESSION_FILE, existingDir } from './places';

/** What the user is told about a competition before it is deleted. */
export interface CompetitionState {
  /** See `competitionStamp`. */
  stamp: string | null;
  /** Known to have neither a route nor a photo; false also when that is not certain. */
  isEmpty: boolean;
  /** The apps that have it open in another tab. */
  openIn: TabApp[];
}

/**
 * A text that differs after every edit in either app, and not after merely looking: both
 * count their edits in `version`, and what they add by themselves leaves it alone. Null
 * when it cannot be told, which never counts as unchanged. Never rejects.
 */
export async function competitionStamp(storage: SafeReadStorage, id: string): Promise<string | null> {
  /** The part of one session. A damaged one is compared as it is. */
  const partOf = async (dir: DirectoryHandle | null): Promise<unknown> => {
    if (!dir) return 'missing';
    const read = await storage.readJSONResult<{ version?: unknown; updatedAt?: unknown } | null>(dir, SESSION_FILE);
    if (read.status === 'ok') return [read.data?.version, read.data?.updatedAt];
    if (read.status === 'unreadable' && read.reason !== 'parse') throw new Error('A session could not be read');
    return read;
  };
  try {
    const { root } = await storage.init();
    const all = await existingDir(storage, root, COMPETITIONS_DIR);
    const dir = all && (await existingDir(storage, all, id));
    return JSON.stringify([await partOf(dir), await partOf(dir && (await existingDir(storage, dir, CORRIDORS_DIR)))]);
  } catch (error) {
    console.warn('The state of a competition cannot be told:', error);
    return null;
  }
}

/** Is there something in `now` the user did not know when they agreed to `agreed`? */
export const hasNews = (agreed: CompetitionState, now: CompetitionState): boolean =>
  now.stamp !== agreed.stamp || now.openIn.some((app) => !agreed.openIn.includes(app));

/** May it be deleted on the strength of `agreed`? Stricter: not being able to tell is a no. */
export const mayDelete = (agreed: CompetitionState, now: CompetitionState): boolean =>
  agreed.stamp !== null && !hasNews(agreed, now);
