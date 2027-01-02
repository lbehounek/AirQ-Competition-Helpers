/** The state of the backups of the listed competitions, and the backups that run by themselves. */
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { contentMark } from '@airq/shared-project-file';
import type { SafeReadStorage } from '@airq/shared-storage';
import { backUp, listAll, type BackUpProgress } from '../backUp';
import { withBackupLock } from '../lock';
import { loadRecord, storeRecord, type BackupRecord } from '../record';
import { backupState, type BackupState } from '../state';
import type { AccountState, DriveAccount, DriveFile } from '../types';
import type { BackupEntry } from '../backups';

/** What one competition shows: its state, or the backup that is running by itself. */
export type BackupView = BackupState | { at: 'sending'; progress: BackUpProgress | null };

export interface Backups {
  account: AccountState;
  /** Missing for a competition whose state is not read yet: show nothing, not "only here". */
  views: Record<string, BackupView | undefined>;
  /** Read the stored state again, after a dialog has changed it. */
  reload: () => void;
  /** Stop a backup that runs by itself. */
  cancel: (competitionId: string) => void;
}

export interface UseBackupsOptions {
  account: DriveAccount;
  storage: SafeReadStorage;
  /** The competitions on the page. */
  competitionIds: readonly string[];
  /** Changes whenever the page has loaded its list again. */
  version: unknown;
  /** Whether a competition is open in another tab, whose unsaved work a backup would miss. */
  isOpenElsewhere: (competitionId: string) => Promise<boolean>;
  /** False while a dialog works with Drive itself, so that two uploads never run at once. */
  mayRunAlone: boolean;
}

/** The account as React sees it. */
export function useAccountState(account: DriveAccount): AccountState {
  return useSyncExternalStore(account.subscribe, account.getState, account.getState);
}

interface Local { record: BackupRecord | null; mark: string | null }

/**
 * Reads what this computer knows about each backup. Once somebody is signed in, it asks Drive
 * what is there (one request for all), and sends the competitions that have changed since
 * their backup: only those this very account has backed up by a click before.
 */
export function useBackups({ account, storage, competitionIds, version, isOpenElsewhere, mayRunAlone }: UseBackupsOptions): Backups {
  const state = useAccountState(account);
  const accountId = state.status === 'signed-in' ? state.about.accountId : null;
  const [local, setLocal] = useState<Record<string, Local>>({});
  /** By the id of the file; null for one that is not on Drive. Null as a whole: not asked. */
  const [onDrive, setOnDrive] = useState<Record<string, DriveFile | null> | null>(null);
  const [sending, setSending] = useState<Record<string, BackUpProgress | null>>({});
  const [reloads, setReloads] = useState(0);
  const running = useRef(new Map<string, AbortController>());
  /** What was tried by itself already, as `id mark`: a failure is not repeated in a loop. */
  const tried = useRef(new Set<string>());
  const ids = competitionIds.join('\n');

  // What is stored here. The mark is read only for what has a backup: it costs a few reads.
  useEffect(() => {
    let stale = false;
    void (async () => {
      const next: Record<string, Local> = {};
      for (const id of ids ? ids.split('\n') : []) {
        const record = await loadRecord(storage, id);
        next[id] = { record, mark: record?.fileId ? await contentMark(storage, id) : null };
        if (stale) return;
      }
      setLocal(next);
    })();
    return () => { stale = true; };
  }, [storage, ids, version, reloads]);

  // What is on Drive, asked once after signing in and after every backup. Forgotten at
  // sign-out: the Back button must not show the next person what was there.
  useEffect(() => {
    if (accountId === null) {
      setOnDrive(null);
      return undefined;
    }
    let stale = false;
    listAll(account.send, 'backup').then(
      (files) => { if (!stale) setOnDrive(Object.fromEntries(files.map((file) => [file.id, file]))); },
      () => { if (!stale) setOnDrive(null); }, // not knowing is not "gone"
    );
    return () => { stale = true; };
  }, [account, accountId, reloads]);

  const reload = useCallback(() => setReloads((count) => count + 1), []);
  const cancel = useCallback((id: string) => running.current.get(id)?.abort(), []);

  // Backups that run by themselves, one after another.
  useEffect(() => {
    if (accountId === null || !mayRunAlone || running.current.size > 0) return;
    const next = Object.entries(local).find(([id, { record, mark }]) =>
      record?.fileId && record.account === accountId && !record.problem && mark !== null && record.mark !== mark
      // Drive was asked and has what this computer sent: otherwise the user decides.
      && onDrive?.[record.fileId]?.props.run === record.run && !tried.current.has(`${id} ${mark}`));
    if (!next) return;
    const [id, { mark }] = next;
    tried.current.add(`${id} ${mark}`);
    const controller = new AbortController();
    running.current.set(id, controller);
    setSending((shown) => ({ ...shown, [id]: null }));
    void (async () => {
      try {
        // Work that another tab has not saved yet would be missing in the backup.
        if (await isOpenElsewhere(id).catch(() => true)) return;
        await withBackupLock(id, () => backUp({
          storage, send: account.send, competitionId: id, automatic: true, signal: controller.signal,
          onProgress: (progress) => setSending((shown) => (id in shown ? { ...shown, [id]: progress } : shown)),
        }));
      } finally {
        running.current.delete(id);
        setSending(({ [id]: _done, ...rest }) => rest);
        reload();
      }
    })();
  }, [account, accountId, local, onDrive, storage, isOpenElsewhere, mayRunAlone, reload]);

  // A page that is left takes its uploads with it.
  useEffect(() => () => { for (const controller of running.current.values()) controller.abort(); }, []);

  const views: Record<string, BackupView | undefined> = {};
  for (const id of competitionIds) {
    const known = local[id];
    if (id in sending) views[id] = { at: 'sending', progress: sending[id] ?? null };
    else if (known) {
      const fileId = known.record?.fileId;
      const file = accountId !== null && onDrive && fileId && known.record?.account === accountId ? onDrive[fileId] ?? null : undefined;
      views[id] = backupState(known.record, known.mark, accountId, file);
    }
  }
  return { account: state, views, reload, cancel };
}

/**
 * Tie a competition that was just opened from Drive to the backup it came from, so that
 * the page shows it as backed up and its next backup goes into the same file. Never rejects.
 */
export async function tieToBackup(storage: SafeReadStorage, competitionId: string, account: DriveAccount, entry: BackupEntry): Promise<void> {
  try {
    const state = account.getState();
    const file = await account.send.read(entry.fileId);
    if (state.status !== 'signed-in' || !file || file.trashed || !file.props.run || !file.props.code) return;
    // The file may have got new content while this one was being downloaded and opened.
    // The record then keeps the `run` that WAS downloaded: the page shows "a newer version
    // on Drive", and the next backup from here goes beside it and never over it.
    const same = file.props.run === entry.run;
    await storeRecord(storage, competitionId, {
      v: 1, account: state.about.accountId, fileId: file.id, code: file.props.code, run: entry.run,
      at: same ? file.modifiedTime : entry.when, size: same ? file.size : entry.size, mark: await contentMark(storage, competitionId),
    });
  } catch {
    // Without the tie the competition is simply "only on this computer".
  }
}
