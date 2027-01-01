/** What the start page says about the backup of one competition. */
import type { BackupRecord } from './record';
import type { BackupOrigin, DriveFile } from './types';

export type BackupState =
  /** Never backed up. */
  | { at: 'local' }
  | { at: 'backed-up'; when: string; code: string; fileId: string; beside?: { at: string; from?: BackupOrigin } }
  /** Changed here since the backup. */
  | { at: 'changed'; when: string; code: string }
  /** The last try failed; `when` is the backup that is still there, if any. */
  | { at: 'failed'; when: string | null; reason: 'failed' | 'full' }
  /** The file or the folder is shared, so nothing new was sent. */
  | { at: 'exposed'; when: string | null; fileId: string | null }
  /** The backup was deleted on Drive. */
  | { at: 'gone' }
  /** It is backed up to another account than the one signed in. */
  | { at: 'other-account' }
  /** Another computer sent a newer version and nothing has changed here. */
  | { at: 'newer'; when: string; from?: BackupOrigin; fileId: string };

/**
 * The state from what is stored here. `mark` is that of the content now (null: not known, which
 * counts as unchanged), `accountId` the signed-in account (null: nobody), `onDrive` the
 * file as Drive has it now (undefined: not asked, null: not there).
 */
export function backupState(record: BackupRecord | null, mark: string | null, accountId: string | null, onDrive?: DriveFile | null): BackupState {
  if (!record || (!record.fileId && !record.problem)) return { at: 'local' };
  if (accountId !== null && record.account !== accountId) return { at: 'other-account' };
  const { fileId, at: when, code } = record;
  if (record.problem === 'exposed') return { at: 'exposed', when, fileId };
  if (record.problem === 'gone' || onDrive === null || onDrive?.trashed) return { at: 'gone' };
  if (record.problem) return { at: 'failed', when: fileId ? when : null, reason: record.problem };
  if (!fileId || !when) return { at: 'local' };
  const isChanged = mark !== null && record.mark !== mark;
  if (onDrive && onDrive.props.run !== record.run && !isChanged) return { at: 'newer', when: onDrive.modifiedTime, from: onDrive.props.from, fileId };
  if (isChanged) return { at: 'changed', when, code };
  return { at: 'backed-up', when, code, fileId, ...(record.beside ? { beside: record.beside } : {}) };
}
