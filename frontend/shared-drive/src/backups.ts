/** The backups on Drive: listing them, fetching one, and what may be deleted here after signing out. */
import { contentMark, FORMAT_VERSION, PART_BYTES as READ_BYTES } from '@airq/shared-project-file';
import type { SafeReadStorage } from '@airq/shared-storage';
import { loadRecord } from './record';
import { DriveError, type BackupOrigin, type DriveFile, type DriveSend } from './types';

/** One backup as the list shows it. */
export interface BackupEntry {
  fileId: string;
  code: string;
  /** Name of the competition; empty when the private field is missing. */
  name: string;
  when: string;
  /** The `run` of the upload that made this content; tells it from a later one in the same file. */
  run: string;
  from?: BackupOrigin;
  size: number;
  /** Saved by a newer version of the app than this one; it cannot be opened here. */
  isNewer: boolean;
  /** Somebody else can see the file. */
  exposed: boolean;
}

/** Every backup on the Drive, newest first. Files without our code are not ours to show. */
export async function listBackups(send: DriveSend): Promise<BackupEntry[]> {
  const entries: BackupEntry[] = [];
  let next: string | undefined;
  for (let page = 0; page < 50; page++) {
    const answer = await send.list('backup', next);
    for (const file of answer.files) {
      if (file.isFolder || file.trashed || !file.props.code || !file.props.run) continue;
      entries.push({
        fileId: file.id,
        code: file.props.code,
        name: file.props.name ?? '',
        when: file.modifiedTime,
        run: file.props.run,
        from: file.props.from,
        size: file.size,
        isNewer: Number(file.props.format ?? 0) > FORMAT_VERSION,
        exposed: file.exposed,
      });
    }
    next = answer.next;
    if (!next) break;
  }
  return entries.sort((a, b) => b.when.localeCompare(a.when));
}

/**
 * Fetch a backup whole, in parts, so that a cut connection costs one part and not the
 * file. Rejects with a `DriveError`, or with an `AbortError` when cancelled. The result
 * goes to the ordinary opening of a file, which checks every byte of it.
 */
export async function downloadBackup(
  send: DriveSend,
  entry: Pick<BackupEntry, 'fileId' | 'size'>,
  { signal, onProgress, pause = (ms: number) => new Promise<void>((done) => setTimeout(done, ms)) }: {
    signal?: AbortSignal;
    onProgress?: (received: number, total: number) => void;
    pause?: (ms: number) => Promise<void>;
  } = {},
): Promise<Blob> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let tries = 0;
  for (let at = 0; at < entry.size;) {
    signal?.throwIfAborted();
    const end = Math.min(at + READ_BYTES, entry.size);
    try {
      parts.push(await send.downloadPart(entry.fileId, at, end));
      at = end;
      tries = 0;
      onProgress?.(at, entry.size);
    } catch (error) {
      // A few tries for what may pass; the file on Drive does not change meanwhile.
      if (!(error instanceof DriveError) || (error.kind !== 'offline' && error.kind !== 'busy') || ++tries > 4) throw error;
      await pause(1000 * 2 ** tries);
    }
  }
  return new Blob(parts, { type: 'application/zip' });
}

/**
 * Whether the competition may be offered for deleting from this computer: only when Drive
 * was asked just now and has the backup whole, ours, and of the content as it is here.
 * Anything that cannot be confirmed counts as no. Never rejects.
 */
export async function isSafelyBackedUp(storage: SafeReadStorage, send: DriveSend, accountId: string, competitionId: string): Promise<boolean> {
  try {
    const record = await loadRecord(storage, competitionId);
    if (!record?.fileId || record.account !== accountId || record.problem || record.incomplete || record.mark === null) return false;
    if ((await contentMark(storage, competitionId)) !== record.mark) return false;
    const file: DriveFile | null = await send.read(record.fileId);
    return file !== null && !file.trashed && file.props.run === record.run && file.size === record.size;
  } catch {
    return false;
  }
}
