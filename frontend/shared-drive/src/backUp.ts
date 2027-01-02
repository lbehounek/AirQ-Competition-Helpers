/**
 * One backup of one competition to the user's Drive: the rules, the same on the web and in
 * the Windows app. Never rejects; every outcome is a result.
 *
 * The first requirement is that nothing of a competition gets out before it is flown:
 *  - the file and the folder are checked to be private before anything is sent, again
 *    before the last part and once more after it;
 *  - nothing here can share: `DriveSend` has no such request;
 *  - the name of the file says nothing, the name of the competition is a private field.
 *
 * The second is that two computers never overwrite each other: every upload writes a new
 * `run` into the file. When Drive holds another `run` than the one this computer sent
 * last, somebody else has been there, and this backup becomes a second file next to it.
 */
import { findCompetition } from '@airq/competitions';
import { contentMark, FORMAT_VERSION, saveProject, windowsBridge, windowsPhotoReader, type SaveProjectResult } from '@airq/shared-project-file';
import type { SafeReadStorage } from '@airq/shared-storage';
import { BACKUP_FOLDER_NAME, backupFileName, fitProperty, newCode, newRun } from './names';
import { loadRecord, storeRecord, type BackupProblem, type BackupRecord } from './record';
import { DriveError, type BackupOrigin, type BackupProps, type DriveAbout, type DriveFailure, type DriveFile, type DriveSend, type UploadTarget } from './types';

/** Parts of an upload: a multiple of 256 KB, as Google requires. */
export const PART_BYTES = 4 * 1024 * 1024;
/**
 * Room that has to stay free on the Drive after the backup. The same space is used by the
 * user's e-mail, which stops arriving when it runs out.
 */
export const KEEP_FREE_BYTES = 500 * 1024 * 1024;
/** Bigger competitions are not sent by themselves, only by a click. */
export const AUTO_LIMIT_BYTES = 200 * 1024 * 1024;
/** Without any progress for this long, the upload stops and waits for a click. */
export const STALL_MS = 10 * 60 * 1000;
/** How many times in a row Google may say "later" before the backup gives up. */
const BUSY_TRIES = 5;

export type SavedProject = Extract<SaveProjectResult, { status: 'saved' }>;

export type BackUpProgress =
  | { phase: 'reading'; done: number; total: number }
  | { phase: 'checking' }
  /** `waiting`: the connection is gone and the upload goes on when it is back. */
  | { phase: 'sending'; sent: number; total: number; waiting: boolean };

export type BackUpResult =
  | {
      status: 'backed-up';
      record: BackupRecord;
      file: DriveFile;
      /** Drive had another version from another computer; this one was stored next to it. */
      beside?: { at: string; from?: BackupOrigin };
      /** The file turned out to be shared after it was sent. */
      exposedAfter: boolean;
    }
  /** Photos or values are missing; ask before replacing a whole backup by it. */
  | { status: 'incomplete'; saved: SavedProject; mark: string | null }
  /** The file or the folder on Drive is not private, so nothing was sent. */
  | { status: 'exposed'; what: 'file' | 'folder'; fileId: string }
  /** The backup is in the bin of Drive or deleted. Nothing was sent. */
  | { status: 'gone' }
  | { status: 'full'; freeBytes: number; neededBytes: number }
  /** Over `AUTO_LIMIT_BYTES`, and nobody clicked. */
  | { status: 'too-large' }
  /** The competition could not be made into a file. */
  | { status: 'not-saved'; result: Exclude<SaveProjectResult, { status: 'saved' }> }
  | { status: 'cancelled' }
  | { status: 'failed'; kind: DriveFailure; reason: string };

export interface BackUpOptions {
  storage: SafeReadStorage;
  send: DriveSend;
  competitionId: string;
  /** The file, when the caller has prepared and shown it already. */
  saved?: SavedProject;
  /**
   * The mark of the content `saved` was made from, as the `incomplete` answer gave it.
   * Without it a prepared file is recorded with no mark, which never counts as backed up.
   */
  mark?: string | null;
  signal?: AbortSignal;
  onProgress?: (progress: BackUpProgress) => void;
  /** Nobody clicked: never asks, never replaces a backup by an incomplete or shared one. */
  automatic?: boolean;
  /** The user has read what is missing and wants it sent. */
  allowIncomplete?: boolean;
  /** The user shares the file on purpose. For this one upload only. */
  allowExposed?: boolean;
  /** The backup on Drive is gone and the user wants a new one. */
  startAgain?: boolean;
  /** Wait before trying again; resolves early when the connection is back. Tests pass a short one. */
  pause?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
}

/** Thrown inside to leave with a result. */
class Stop extends Error {
  readonly result: BackUpResult;
  constructor(result: BackUpResult) {
    super(result.status);
    this.result = result;
  }
}

const isIncomplete = (saved: SavedProject): boolean =>
  saved.photoProblems.length > 0 || saved.editsLost.length > 0 || saved.valuesLost.length > 0
  || saved.lostVariants.all || saved.lostVariants.names.length > 0 || saved.originalRouteLost;

/** Wait `ms`, or less when the browser says the connection is back. */
export function pauseOrOnline(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const target = typeof window !== 'undefined' && typeof window.addEventListener === 'function' ? window : null;
    const done = () => {
      clearTimeout(timer);
      target?.removeEventListener('online', done);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    target?.addEventListener('online', done);
    signal?.addEventListener('abort', done);
  });
}

/** The name of the competition as the list has it; empty when the list does not know it. */
async function nameOf(storage: SafeReadStorage, id: string): Promise<string> {
  const { root } = await storage.init();
  return (await findCompetition(storage, root, id).catch(() => null))?.name ?? '';
}

/** Every page of a list. */
export async function listAll(send: DriveSend, kind: 'backup' | 'folder'): Promise<DriveFile[]> {
  const files: DriveFile[] = [];
  let next: string | undefined;
  // A limit, so that an answer that always names a next page cannot keep the app busy for ever.
  for (let page = 0; page < 50; page++) {
    const answer = await send.list(kind, next);
    files.push(...answer.files);
    next = answer.next;
    if (!next) break;
  }
  return files;
}

/** Our folder on Drive; made, and set to limited access, when there is none. */
export async function backupFolder(send: DriveSend): Promise<DriveFile> {
  const [existing] = await listAll(send, 'folder');
  if (existing) return existing;
  const created = await send.createFolder(BACKUP_FOLDER_NAME);
  // Limited access: moved into a shared folder later, others see it but cannot open it.
  // The backup works without it, and every upload checks the sharing anyway.
  const limited = await send.limitFolder(created.id).catch(() => false);
  return { ...created, limited };
}

/**
 * Back up the competition. See the top of the file for the rules.
 *
 * Nothing is deleted or overwritten on Drive until the last part has arrived: until then
 * Drive keeps the previous backup whole.
 */
export async function backUp(options: BackUpOptions): Promise<BackUpResult> {
  const { storage, send, competitionId: id, signal, onProgress, automatic = false, pause = pauseOrOnline, now = Date.now } = options;
  const stopIfCancelled = () => { if (signal?.aborted) throw new Stop({ status: 'cancelled' }); };
  /** Remember a problem the start page has to show after a reload as well. */
  const remember = async (problem: BackupProblem | undefined, about: DriveAbout | null): Promise<void> => {
    const record = await loadRecord(storage, id);
    if (record && about && record.account !== about.accountId) return; // somebody else's record stays as it is
    if (!record && !about) return;
    const next: BackupRecord = record ?? { v: 1, account: about!.accountId, fileId: null, code: newCode(), run: null, at: null, size: null, mark: null };
    if (next.problem === problem) return;
    await storeRecord(storage, id, { ...next, problem }).catch(() => false);
  };
  let about: DriveAbout | null = null;

  try {
    // 1. The file. The mark is taken first: a change made while the photos are read then
    //    counts as not backed up, which only costs one more backup.
    //    A file the caller prepared earlier keeps the mark of THAT moment: the competition
    //    may have changed since, and the newer mark would call the old file a backup of it.
    const mark = options.saved ? options.mark ?? null : await contentMark(storage, id);
    const bridge = windowsBridge();
    const from: BackupOrigin = bridge ? 'windows' : 'web';
    const made = options.saved ?? await saveProject(storage, id, {
      savedBy: { platform: from },
      signal,
      onProgress: ({ done, total }) => onProgress?.({ phase: 'reading', done, total }),
      ...(bridge ? { readPhoto: windowsPhotoReader(bridge) } : {}),
    });
    if (made.status === 'cancelled') return { status: 'cancelled' };
    if (made.status !== 'saved') return { status: 'not-saved', result: made };
    const saved = made;
    const size = saved.file.size;
    const incomplete = isIncomplete(saved);
    if (incomplete && (automatic || !options.allowIncomplete)) return { status: 'incomplete', saved, mark };
    if (automatic && size > AUTO_LIMIT_BYTES) return { status: 'too-large' };
    stopIfCancelled();

    // 2. Whose Drive it is, and what is there.
    onProgress?.({ phase: 'checking' });
    about = await send.about();
    const stored = await loadRecord(storage, id);
    // A record of another account is somebody else's backup: this one starts its own.
    let record = stored && stored.account === about.accountId ? stored : null;
    if (automatic && !record?.fileId) return { status: 'failed', kind: 'refused', reason: 'not-backed-up-by-a-click' };

    const folder = await backupFolder(send);
    const exposed = (what: 'file' | 'folder', file: DriveFile) => {
      if (file.exposed && (automatic || !options.allowExposed)) throw new Stop({ status: 'exposed', what, fileId: file.id });
    };
    exposed('folder', folder);

    let target: UploadTarget | null = null;
    let beside: { at: string; from?: BackupOrigin } | undefined;
    let current = record?.fileId ? await send.read(record.fileId) : null;
    // The first upload may have finished although its answer got lost: look for its `run`.
    if (!current && record?.pending && !record.fileId) {
      current = (await listAll(send, 'backup')).find((file) => file.props.run === record!.pending!.run) ?? null;
    }
    if (record?.fileId && (!current || current.trashed)) {
      if (!options.startAgain || automatic) throw new Stop({ status: 'gone' });
      record = { ...record, fileId: null, run: null, at: null, size: null, mark: null };
      current = null;
    }
    if (current) {
      exposed('file', current);
      const { pending } = record!;
      if (pending && current.props.run === pending.run) {
        // It had arrived. When nothing has changed since, there is nothing to send.
        record = { ...record!, fileId: current.id, code: pending.code, run: pending.run, at: current.modifiedTime, size: current.size, mark: pending.mark, pending: undefined, problem: undefined };
        if (pending.mark === mark && current.size === size) {
          await storeRecord(storage, id, record);
          return { status: 'backed-up', record, file: current, exposedAfter: current.exposed };
        }
      }
      if (current.props.run === record!.run) target = { fileId: current.id };
      else beside = { at: current.modifiedTime, from: current.props.from };
    }

    // 3. Room. Asked before sending: a full Drive would refuse it only at the end.
    if (about.limit !== null) {
      const freeBytes = Math.max(about.limit - about.usage, 0);
      if (freeBytes - size < KEEP_FREE_BYTES) throw new Stop({ status: 'full', freeBytes, neededBytes: size });
    }
    stopIfCancelled();

    // 4. The upload. Its `run` is stored first, see `BackupRecord.pending`.
    const code = target ? record!.code : newCode();
    const props: BackupProps = { code, name: fitProperty('name', await nameOf(storage, id)), format: String(FORMAT_VERSION), from, run: newRun() };
    if (!target) target = { folderId: folder.id, name: backupFileName(code) };
    const base: BackupRecord = record ?? { v: 1, account: about.accountId, fileId: null, code, run: null, at: null, size: null, mark: null };
    if (!(await storeRecord(storage, id, { ...base, pending: { run: props.run, mark, code, fileId: 'fileId' in target ? target.fileId : null } }))) {
      return { status: 'not-saved', result: { status: 'nothing-to-save' } };
    }

    const sendAll = async (to: UploadTarget): Promise<DriveFile | 'changed-elsewhere'> => {
      let upload = await send.start(to, size, props);
      let sent = 0;
      let busy = 0;
      let restarts = 0;
      let lastProgress = now();
      onProgress?.({ phase: 'sending', sent, total: size, waiting: false });
      for (;;) {
        stopIfCancelled();
        const end = Math.min(sent + PART_BYTES, size);
        try {
          if (end === size) {
            // Once more before the part that replaces the old content.
            // A folder that cannot be read any more, or lies in the bin, is not a private
            // one: nothing is assumed from the answer of a while ago.
            const folderNow = await send.read(folder.id);
            if (!folderNow || folderNow.trashed) throw new DriveError('gone', 'folder');
            exposed('folder', folderNow);
            if ('fileId' in to) {
              const before = await send.read(to.fileId);
              if (!before || before.trashed || before.props.run !== record?.run) return 'changed-elsewhere';
              exposed('file', before);
            }
          }
          const answer = await send.sendPart(upload, sent, new Uint8Array(await saved.file.slice(sent, end).arrayBuffer()), size);
          if (answer.status === 'done') return answer.file;
          // Never assumed: Google says how much it has.
          if (answer.received > size) throw new DriveError('bad-answer', 'received-more-than-sent');
          if (answer.received > sent) lastProgress = now();
          // Google answers, but takes nothing: the same limit as for a cut connection,
          // and a pause, so that the same part is not sent round and round.
          else if (now() - lastProgress > STALL_MS) throw new DriveError('busy', 'no-progress');
          else await pause(1000 + Math.random() * 1000, signal);
          sent = answer.received;
          busy = 0;
          onProgress?.({ phase: 'sending', sent, total: size, waiting: false });
        } catch (error) {
          let failure = error;
          // Wait and ask how much has arrived, for as long as the trouble is one that may pass.
          while (failure instanceof DriveError && (failure.kind === 'offline' || failure.kind === 'busy')) {
            if (failure.kind === 'busy' && ++busy > BUSY_TRIES) throw failure;
            if (now() - lastProgress > STALL_MS) throw failure;
            onProgress?.({ phase: 'sending', sent, total: size, waiting: failure.kind === 'offline' });
            await pause(Math.min(1000 * 2 ** Math.min(busy, 5), 32_000) + Math.random() * 1000, signal);
            stopIfCancelled();
            try {
              const answer = await send.ask(upload, size);
              if (answer.status === 'done') return answer.file;
              if (answer.received > sent) lastProgress = now();
              sent = answer.received;
              failure = null;
            } catch (again) {
              failure = again;
            }
          }
          if (failure === null) continue;
          if (!(failure instanceof DriveError) || failure.kind !== 'gone' || restarts++ >= 1) throw failure;
          // Google does not know the upload any more. It may have finished, with the answer
          // lost on the way: then the file carries the `run` of this upload.
          const arrived = 'fileId' in to ? await send.read(to.fileId) : (await listAll(send, 'backup')).find((file) => file.props.run === props.run);
          if (arrived && arrived.props.run === props.run) return arrived;
          // Expired: the previous backup is untouched. From the beginning.
          upload = await send.start(to, size, props);
          sent = 0;
        }
      }
    };

    let file = await sendAll(target);
    if (file === 'changed-elsewhere') {
      // Another computer got there first. Ours goes next to it, under a new code.
      const other = 'fileId' in target ? await send.read(target.fileId) : null;
      if (other && !other.trashed) beside = { at: other.modifiedTime, from: other.props.from };
      props.code = newCode();
      record = null;
      const again = await sendAll({ folderId: folder.id, name: backupFileName(props.code) });
      if (again === 'changed-elsewhere') throw new DriveError('bad-answer', 'new-file-changed');
      file = again;
    }

    // 5. Only what Drive confirms counts as backed up.
    if (file.size !== size || file.props.run !== props.run) throw new DriveError('bad-answer', 'size-after-upload');
    const after = (await send.read(file.id).catch(() => null)) ?? file;
    if (after.trashed) throw new DriveError('gone', 'binned-after-upload');
    const done: BackupRecord = {
      v: 1, account: about.accountId, fileId: file.id, code: props.code, run: props.run, at: file.modifiedTime, size, mark,
      ...(beside ? { beside } : {}),
      ...(incomplete ? { incomplete: true as const } : {}),
      ...(after.exposed ? { problem: 'exposed' as const } : {}),
    };
    await storeRecord(storage, id, done);
    return { status: 'backed-up', record: done, file, ...(beside ? { beside } : {}), exposedAfter: after.exposed };
  } catch (error) {
    if (error instanceof Stop) {
      const { status } = error.result;
      if (status === 'exposed' || status === 'gone' || status === 'full') await remember(status, about);
      return error.result;
    }
    const failure: BackUpResult = error instanceof DriveError
      ? { status: 'failed', kind: error.kind, reason: error.reason }
      // Not the text of the error: it may carry a path or a name.
      : { status: 'failed', kind: 'refused', reason: 'unexpected' };
    // Signing in again is no failure of the backup, and needs no mark on the page.
    if (failure.status === 'failed' && failure.kind !== 'sign-in') await remember('failed', about);
    return failure;
  }
}
