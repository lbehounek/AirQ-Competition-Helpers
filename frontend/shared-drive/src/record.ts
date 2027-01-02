/**
 * What this computer remembers about the backup of one competition: `drive.json` in the
 * folder of the competition. It is never part of the saved file, so the format of the file
 * does not change, and it goes away with the competition.
 *
 * It holds Google's number of the account and not the e-mail: the next person at the same
 * computer must not learn whose competition it was.
 */
import { COMPETITIONS_DIR, existingDir } from '@airq/shared-project-file';
import { withSessionLock, type DirectoryHandle, type SafeReadStorage } from '@airq/shared-storage';
import { isDriveId } from './answers';
import { isCode } from './names';
import type { BackupOrigin } from './types';

export const RECORD_FILE = 'drive.json';

/** Why the last try did not end in a backup, when the user has to hear of it again later. */
export type BackupProblem = 'failed' | 'exposed' | 'gone' | 'full';

export interface BackupRecord {
  v: 1;
  /** Google's number of the account the backup is in. */
  account: string;
  /** Null until the first upload has finished. */
  fileId: string | null;
  code: string;
  /** The `run` of the upload that made the content now on Drive. */
  run: string | null;
  /** When Drive got it, by Drive's clock. */
  at: string | null;
  size: number | null;
  /** The mark of the content that was sent, see `contentMark`. */
  mark: string | null;
  /** Where the backup before a conflict came from, to say so once more after a reload. */
  beside?: { at: string; from?: BackupOrigin };
  /**
   * An upload that was started. Written BEFORE the first byte is sent: when the last
   * answer gets lost, the file on Drive carries this `run`, and the app learns from it
   * that its upload had in fact finished.
   */
  pending?: { run: string; mark: string | null; code: string; fileId: string | null };
  problem?: BackupProblem;
  /**
   * Photos or values were missing in what was sent, and the user sent it anyway. Such a
   * backup is never a reason to offer deleting the competition from the computer.
   */
  incomplete?: true;
}

const isText = (value: unknown, longest = 200): value is string => typeof value === 'string' && value.length <= longest;
const orNull = <T>(value: unknown, is: (v: unknown) => v is T): T | null => (is(value) ? value : null);
const isRun = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8,64}$/.test(value);

/** A stored record with every field checked; null when it is not one. */
export function readRecord(raw: unknown): BackupRecord | null {
  const r = (typeof raw === 'object' && raw !== null ? raw : {}) as Record<string, unknown>;
  if (r.v !== 1 || !isText(r.account, 64) || !r.account || !isCode(r.code)) return null;
  const pending = r.pending as Record<string, unknown> | undefined;
  const beside = r.beside as Record<string, unknown> | undefined;
  const problem = (['failed', 'exposed', 'gone', 'full'] as const).find((one) => one === r.problem);
  return {
    v: 1,
    account: r.account,
    fileId: orNull(r.fileId, isDriveId),
    code: r.code,
    run: orNull(r.run, isRun),
    at: isText(r.at, 40) && !Number.isNaN(Date.parse(r.at)) ? r.at : null,
    size: typeof r.size === 'number' && Number.isFinite(r.size) && r.size >= 0 ? r.size : null,
    mark: orNull(r.mark, (v): v is string => isText(v, 40)),
    ...(beside && isText(beside.at, 40) ? { beside: { at: beside.at, ...(beside.from === 'web' || beside.from === 'windows' ? { from: beside.from } : {}) } } : {}),
    ...(pending && isRun(pending.run) && isCode(pending.code)
      ? { pending: { run: pending.run, mark: orNull(pending.mark, (v): v is string => isText(v, 40)), code: pending.code, fileId: orNull(pending.fileId, isDriveId) } }
      : {}),
    ...(problem ? { problem } : {}),
    ...(r.incomplete === true ? { incomplete: true as const } : {}),
  };
}

/** The folder of a competition, or null when it is gone. Never creates it. */
async function folderOf(storage: SafeReadStorage, id: string): Promise<DirectoryHandle | null> {
  const { root } = await storage.init();
  const all = await existingDir(storage, root, COMPETITIONS_DIR);
  return all && existingDir(storage, all, id);
}

/** The record of a competition; null when there is none or it cannot be read. Never rejects. */
export async function loadRecord(storage: SafeReadStorage, id: string): Promise<BackupRecord | null> {
  try {
    const dir = await folderOf(storage, id);
    return dir ? readRecord(await storage.readJSON<unknown>(dir, RECORD_FILE)) : null;
  } catch {
    return null;
  }
}

/**
 * Store the record. Under the lock of the competition, so that it is never written into a
 * folder the start page is just deleting. False when the competition is gone.
 */
export async function storeRecord(storage: SafeReadStorage, id: string, record: BackupRecord): Promise<boolean> {
  return withSessionLock(id, async () => {
    const dir = await folderOf(storage, id);
    if (!dir) return false;
    await storage.writeJSON(dir, RECORD_FILE, record);
    return true;
  });
}
