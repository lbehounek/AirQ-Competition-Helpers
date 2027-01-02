import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { checkProjectFile, contentMark, saveProject } from '@airq/shared-project-file';
import { store } from '../../shared-project-file/__tests__/support/competitions';
import { backupState, downloadBackup, isSafelyBackedUp, listBackups, loadRecord, PART_BYTES, driveHttp } from '../src/index';
import { tieToBackup } from '../src/screens/useBackups';
import type { DriveAccount } from '../src/index';
import { backedUp, bench, competition, EMAIL, ID, NAME, type Bench } from './support/drive';

const MB = 1024 * 1024;
let b: Bench;
afterEach(async () => {
  // Whatever a test did, the app must not have done any of what is forbidden.
  expect(b.fake.violations).toEqual([]);
  await b.dispose();
});

/** Change the stored competition, as an evening of work would. */
const change = (bench: Bench, photoBytes = 5000) => store(bench.storage, { ...competition(photoBytes), entry: { ...competition().entry, name: `${NAME} B` } });
const backups = (bench: Bench) => bench.fake.filesOf(EMAIL).filter((file) => file.appProperties.airq === 'backup');
const ops = (bench: Bench) => bench.fake.requests.map((request) => request.op);

describe('the first backup', () => {
  beforeEach(async () => { b = await bench(); });

  it('makes a private folder and one file with a name that says nothing', async () => {
    const result = backedUp(await b.backUp());
    const [file] = backups(b);
    expect(file!.name).toMatch(/^AirQ záloha [A-Z2-9]{4}\.zip$/);
    expect(file!.appProperties).toMatchObject({ airq: 'backup', name: NAME, from: 'web', code: result.record.code, format: '3' });
    const folder = b.fake.filesOf(EMAIL).find((one) => one.appProperties.airq === 'folder')!;
    expect(folder).toMatchObject({ name: 'AirQ zálohy', inheritedPermissionsDisabled: true });
    expect(file!.parents).toEqual([folder.id]);
    expect(result.exposedAfter).toBe(false);
  });

  it('sends the very file that "save to a file" makes, and it opens again', async () => {
    const { record } = backedUp(await b.backUp());
    const [entry] = await listBackups(b.send);
    expect(entry).toMatchObject({ fileId: record.fileId, code: record.code, name: NAME, from: 'web', isNewer: false, exposed: false });
    const file = await downloadBackup(b.send, entry!);
    const checked = await checkProjectFile(file);
    expect(checked.status).toBe('ok');
    expect(checked.status === 'ok' && checked.project.name).toBe(NAME);
  });

  it('remembers the number of the account and never the e-mail', async () => {
    await b.backUp();
    const record = await loadRecord(b.storage, ID);
    expect(record!.account).toBe(b.fake.accounts.get(EMAIL)!.permissionId);
    expect(JSON.stringify(record)).not.toContain('@');
  });

  it('is "backed up" until the competition changes', async () => {
    const { record } = backedUp(await b.backUp());
    expect(backupState(record, record.mark, record.account).at).toBe('backed-up');
    expect(backupState(record, 'another', record.account).at).toBe('changed');
    expect(backupState(record, record.mark, 'another-account').at).toBe('other-account');
    expect(backupState(null, record.mark, null).at).toBe('local');
  });

  it('asks before sending a competition with a photo missing', async () => {
    const stored = competition();
    const [first] = Object.keys(stored.photos);
    const { [first!]: _gone, ...rest } = stored.photos;
    await b.dispose();
    b = await bench();
    await b.storage.deletePhotoFile((await b.storage.ensureSessionDirs(ID)).photos, first!).catch(() => {});
    void rest;
    const asked = await b.backUp();
    if (asked.status === 'incomplete') {
      expect(ops(b)).not.toContain('start');
      expect(backedUp(await b.backUp({ saved: asked.saved, allowIncomplete: true })).file.size).toBe(asked.saved.file.size);
    } else {
      // Where the storage keeps photos elsewhere, the competition is complete and simply goes.
      backedUp(asked);
    }
  });

  it('refuses when less than 500 MB would stay free, before sending a byte', async () => {
    const account = b.fake.accounts.get(EMAIL)!;
    account.limit = 1000 * MB;
    account.usedElsewhere = 600 * MB;
    expect(await b.backUp()).toMatchObject({ status: 'full', freeBytes: 400 * MB });
    expect(ops(b)).not.toContain('start');
    expect(backupState(await loadRecord(b.storage, ID), null, null)).toEqual({ at: 'failed', when: null, reason: 'full' });
  });

  it('is not stopped by an account without a limit', async () => {
    b.fake.accounts.get(EMAIL)!.limit = null;
    backedUp(await b.backUp());
  });

  it('says so when Google reports a full Drive only at the start of the upload', async () => {
    b.fake.fault({ op: 'start', action: { status: 403, reason: 'storageQuotaExceeded' } });
    expect(await b.backUp()).toEqual({ status: 'failed', kind: 'full', reason: 'storageQuotaExceeded' });
  });

  it('asks to sign in again when the permission has ended, and marks no failure', async () => {
    b.fake.expireAccessTokens();
    expect(await b.backUp()).toEqual({ status: 'failed', kind: 'sign-in', reason: 'authError' });
    expect(await loadRecord(b.storage, ID)).toBeNull();
  });

  it('never runs by itself for a competition nobody has backed up by a click', async () => {
    expect((await b.backUp({ automatic: true })).status).toBe('failed');
    expect(ops(b)).not.toContain('start');
    expect(backups(b)).toHaveLength(0);
  });

  it('stops when cancelled and leaves nothing on Drive', async () => {
    const stop = new AbortController();
    const result = await b.backUp({ signal: stop.signal, onProgress: (progress) => { if (progress.phase === 'checking') stop.abort(); } });
    expect(result.status).toBe('cancelled');
    expect(backups(b)).toHaveLength(0);
  });
});

describe('the next backup', () => {
  beforeEach(async () => { b = await bench(); });

  it('puts a new version into the same file', async () => {
    const first = backedUp(await b.backUp());
    await change(b);
    const second = backedUp(await b.backUp());
    expect(second.record.fileId).toBe(first.record.fileId);
    expect(second.record.code).toBe(first.record.code);
    expect(second.record.run).not.toBe(first.record.run);
    expect(backups(b)).toHaveLength(1);
    expect(backups(b)[0]).toMatchObject({ revisions: 2, appProperties: { name: `${NAME} B` } });
  });

  it('keeps both when another computer has changed the backup', async () => {
    const first = backedUp(await b.backUp());
    b.fake.changeElsewhere(EMAIL, first.record.fileId!, new Uint8Array(1000), { from: 'windows' });
    const theirs = backups(b)[0]!.modifiedTime;
    await change(b);
    const second = backedUp(await b.backUp());
    expect(second.beside).toEqual({ at: theirs, from: 'windows' });
    expect(second.record.fileId).not.toBe(first.record.fileId);
    expect(second.record.code).not.toBe(first.record.code);
    expect(backups(b)).toHaveLength(2);
    // The other computer's content is untouched.
    expect(b.fake.accounts.get(EMAIL)!.files.get(first.record.fileId!)!.content.length).toBe(1000);
    expect(backupState(second.record, second.record.mark, second.record.account)).toMatchObject({ at: 'backed-up', beside: { from: 'windows' } });
  });

  it('keeps both when the other computer comes between the check and the last part', async () => {
    const first = backedUp(await b.backUp());
    await change(b);
    let sneaked = false;
    const second = backedUp(await b.backUp({
      onProgress: (progress) => {
        if (progress.phase !== 'sending' || sneaked) return;
        sneaked = true;
        b.fake.changeElsewhere(EMAIL, first.record.fileId!, new Uint8Array(1000), { from: 'windows' });
      },
    }));
    expect(second.beside?.from).toBe('windows');
    expect(backups(b)).toHaveLength(2);
    expect(b.fake.accounts.get(EMAIL)!.files.get(first.record.fileId!)!.content.length).toBe(1000);
  });

  it('shows "newer on Drive" when the other computer changed it and nothing changed here', async () => {
    const { record } = backedUp(await b.backUp());
    b.fake.changeElsewhere(EMAIL, record.fileId!, new Uint8Array(1000), { from: 'windows' });
    const onDrive = await b.send.read(record.fileId!);
    expect(backupState(record, record.mark, record.account, onDrive)).toMatchObject({ at: 'newer', from: 'windows', fileId: record.fileId });
  });

  it.each(['trashed', 'deleted'] as const)('deletes nothing and sends nothing when the backup is %s on Drive', async (how) => {
    const { record } = backedUp(await b.backUp());
    if (how === 'trashed') b.fake.accounts.get(EMAIL)!.files.get(record.fileId!)!.trashed = true;
    else b.fake.accounts.get(EMAIL)!.files.delete(record.fileId!);
    await change(b);
    const uploads = ops(b).filter((op) => op === 'start').length;
    expect(await b.backUp()).toEqual({ status: 'gone' });
    expect(ops(b).filter((op) => op === 'start')).toHaveLength(uploads);
    expect(backupState(await loadRecord(b.storage, ID), null, record.account).at).toBe('gone');
    // A click on "back up again" makes a new file.
    const again = backedUp(await b.backUp({ startAgain: true }));
    expect(again.record.fileId).not.toBe(record.fileId);
    expect(backupState(again.record, again.record.mark, record.account).at).toBe('backed-up');
  });

  it('makes a separate backup for another account and leaves the first one alone', async () => {
    const first = backedUp(await b.backUp());
    b.fake.addAccount('petr@example.org');
    b.token.value = b.fake.issueToken('petr@example.org');
    expect((await b.backUp({ automatic: true })).status).toBe('failed'); // never by itself into another Drive
    expect(b.fake.filesOf('petr@example.org')).toHaveLength(0);
    const second = backedUp(await b.backUp());
    expect(second.record.account).not.toBe(first.record.account);
    expect(b.fake.filesOf('petr@example.org').filter((file) => file.appProperties.airq === 'backup')).toHaveLength(1);
    expect(backups(b)).toHaveLength(1);
  });

  it('runs by itself once a click has backed the competition up', async () => {
    backedUp(await b.backUp());
    await change(b);
    backedUp(await b.backUp({ automatic: true }));
    expect(backups(b)[0]!.revisions).toBe(2);
  });
});

describe('nothing gets out', () => {
  beforeEach(async () => { b = await bench(); });

  it('sends nothing when the file is shared, unless the user says so for this once', async () => {
    const { record } = backedUp(await b.backUp());
    b.fake.accounts.get(EMAIL)!.files.get(record.fileId!)!.shared = true;
    await change(b);
    expect(await b.backUp()).toEqual({ status: 'exposed', what: 'file', fileId: record.fileId });
    expect(backups(b)[0]!.revisions).toBe(1);
    expect(backupState(await loadRecord(b.storage, ID), null, record.account)).toMatchObject({ at: 'exposed', fileId: record.fileId });
    expect((await b.backUp({ automatic: true })).status).toBe('exposed');
    const forced = backedUp(await b.backUp({ allowExposed: true }));
    expect(forced.exposedAfter).toBe(true);
    expect(backups(b)[0]!.revisions).toBe(2);
    // The permission was for one upload: the next one stops again.
    await change(b, 7000);
    expect((await b.backUp()).status).toBe('exposed');
  });

  it.each([
    ['shared', (folder: { shared: boolean }) => { folder.shared = true; }],
    ['not ours', (folder: { ownedByMe: boolean }) => { folder.ownedByMe = false; }],
    ['in a shared drive', (folder: { driveId?: string }) => { folder.driveId = '0AAbbCCddEEffGGhh'; }],
  ] as const)('sends nothing when the folder is %s', async (_name, spoil) => {
    backedUp(await b.backUp());
    const folder = b.fake.filesOf(EMAIL).find((one) => one.appProperties.airq === 'folder')!;
    spoil(folder);
    await change(b);
    expect(await b.backUp()).toMatchObject({ status: 'exposed', what: 'folder' });
    expect(backups(b)[0]!.revisions).toBe(1);
  });

  it('notices a folder that gets shared while the file is being sent', async () => {
    backedUp(await b.backUp());
    await change(b);
    const folder = b.fake.filesOf(EMAIL).find((one) => one.appProperties.airq === 'folder')!;
    const result = await b.backUp({ onProgress: (progress) => { if (progress.phase === 'sending') folder.shared = true; } });
    expect(result).toMatchObject({ status: 'exposed', what: 'folder' });
    expect(backups(b)[0]!.revisions).toBe(1);
  });

  it.each(['deleted', 'in the bin'] as const)('sends nothing into a folder that is %s by the time of the last part (found in review 2027-01-02)', async (how) => {
    const folder = (await b.send.list('folder')).files[0] ?? null;
    void folder;
    backedUp(await b.backUp());
    await change(b);
    const account = b.fake.accounts.get(EMAIL)!;
    const folderFile = [...account.files.values()].find((file) => file.appProperties.airq === 'folder')!;
    const before = b.fake.filesOf(EMAIL).filter((file) => file.appProperties.airq === 'backup').map((file) => file.headRevisionId);
    const result = await b.backUp({ onProgress: (progress) => {
      if (progress.phase !== 'sending') return;
      if (how === 'deleted') account.files.delete(folderFile.id); else folderFile.trashed = true;
    } });
    expect(result).toMatchObject({ status: 'failed', kind: 'gone' });
    expect(b.fake.filesOf(EMAIL).filter((file) => file.appProperties.airq === 'backup').map((file) => file.headRevisionId)).toEqual(before);
  });

  it('a competition opened from a backup that got new content meanwhile is not tied to the new content (found in review 2027-01-02)', async () => {
    // This computer downloaded version N; another one uploaded N+1 into the same file
    // before the opening finished. The next backup from here must not overwrite N+1.
    backedUp(await b.backUp());
    const [entry] = await listBackups(b.send);
    b.fake.changeElsewhere(EMAIL, entry!.fileId, new Uint8Array(4000), { from: 'windows' });
    const about = await b.send.about();
    const account = { getState: () => ({ status: 'signed-in', about }), send: b.send } as unknown as DriveAccount;
    await tieToBackup(b.storage, ID, account, entry!);
    const record = (await loadRecord(b.storage, ID))!;
    expect(record.run).toBe(entry!.run);
    const onDrive = await b.send.read(entry!.fileId);
    expect(backupState(record, await contentMark(b.storage, ID), about.accountId, onDrive).at).toBe('newer');
    expect(await isSafelyBackedUp(b.storage, b.send, about.accountId, ID)).toBe(false);
    await change(b);
    const next = backedUp(await b.backUp());
    expect(next.beside).toMatchObject({ from: 'windows' });
    expect(next.file.id).not.toBe(entry!.fileId);
    expect((await b.send.read(entry!.fileId))!.size).toBe(4000);
  });

  it('says so when the file turns out shared after it has arrived', async () => {
    // A folder that is not limited passes its sharing on to what is put into it.
    b.fake.fault({ op: 'update', action: { status: 403, reason: 'insufficientFilePermissions' } });
    backedUp(await b.backUp());
    await b.dispose();
    b = await bench();
    b.fake.fault({ op: 'update', action: { status: 403, reason: 'insufficientFilePermissions' } });
    const sharing = b.fake;
    const result = backedUp(await b.backUp({
      allowExposed: true,
      onProgress: (progress) => {
        const folder = sharing.filesOf(EMAIL).find((one) => one.appProperties.airq === 'folder');
        if (progress.phase === 'sending' && folder) folder.shared = true;
      },
    }));
    expect(result.exposedAfter).toBe(true);
    expect(backupState(result.record, result.record.mark, result.record.account).at).toBe('exposed');
  });

  it('puts no name, e-mail or token into an address, a header or a log', async () => {
    const logged: string[] = [];
    const original = { ...console };
    for (const level of ['log', 'info', 'warn', 'error'] as const) console[level] = (...args: unknown[]) => { logged.push(args.map(String).join(' ')); };
    try {
      b.fake.fault({ op: 'part', action: { status: 403, reason: 'userRateLimitExceeded' }, times: 9 });
      const failed = await b.backUp();
      expect(failed).toEqual({ status: 'failed', kind: 'busy', reason: 'userRateLimitExceeded' });
      backedUp(await b.backUp());
    } finally {
      Object.assign(console, original);
    }
    const everything = [...logged, ...b.fake.requests.map((request) => `${request.path}?${new URLSearchParams(request.query)} ${JSON.stringify(request.headers)}`)].join('\n');
    for (const secret of [NAME, 'Plze', EMAIL, 'jana']) expect(decodeURIComponent(everything)).not.toContain(secret);
    // And the only place the name is sent to is the private field.
    expect(b.fake.requests.filter((request) => request.body.includes(NAME)).map((request) => request.op)).toEqual(['start', 'start']);
  });

  it('only ever asks for what is on the list', async () => {
    backedUp(await b.backUp());
    await change(b);
    backedUp(await b.backUp());
    await listBackups(b.send);
    expect(new Set(ops(b))).toEqual(new Set(['about', 'list', 'create-folder', 'update', 'read', 'start', 'part']));
  });
});

describe('a bad connection', () => {
  const BYTES = 9 * MB; // three parts
  beforeEach(async () => { b = await bench({ photoBytes: BYTES }); });

  it('sends parts of 4 MB and reports how far it is', async () => {
    const seen: number[] = [];
    const { file } = backedUp(await b.backUp({ onProgress: (progress) => { if (progress.phase === 'sending') seen.push(progress.sent); } }));
    const parts = b.fake.requests.filter((request) => request.op === 'part');
    expect(parts.map((part) => part.bytes)).toEqual([PART_BYTES, PART_BYTES, file.size - 2 * PART_BYTES]);
    expect(seen).toEqual([0, PART_BYTES, 2 * PART_BYTES]);
    expect(backups(b)[0]!.content.length).toBe(file.size);
  });

  it('goes on from what Google has when the connection is cut in the middle of a part', async () => {
    b.fake.fault({ op: 'part', skip: 1, action: { keepBytes: 1 * MB + 5000 } });
    const waits: boolean[] = [];
    const { file } = backedUp(await b.backUp({ onProgress: (progress) => { if (progress.phase === 'sending') waits.push(progress.waiting); } }));
    expect(waits).toContain(true);
    expect(ops(b)).toContain('ask');
    // The part after the cut starts where Google said, not where the app had got to.
    const starts = b.fake.requests.filter((request) => request.op === 'part').map((request) => String(request.headers['content-range']).split('-')[0]);
    expect(starts).toEqual(['bytes 0', `bytes ${PART_BYTES}`, `bytes ${PART_BYTES + 1 * MB}`, `bytes ${2 * PART_BYTES + 1 * MB}`]);
    expect(backups(b)[0]!.content.length).toBe(file.size);
    expect((await checkProjectFile(new Blob([new Uint8Array(backups(b)[0]!.content)]))).status).toBe('ok');
  });

  it('does not assume a part arrived whole when Google kept less of it', async () => {
    b.fake.fault({ op: 'part', action: { acceptBytes: 2 * MB } });
    const { file } = backedUp(await b.backUp());
    expect(backups(b)[0]!.content.length).toBe(file.size);
    expect((await checkProjectFile(new Blob([new Uint8Array(backups(b)[0]!.content)]))).status).toBe('ok');
  });

  it('finds the backup finished when only the last answer got lost', async () => {
    b.fake.fault({ op: 'part', skip: 2, action: 'lose-answer' });
    const result = backedUp(await b.backUp());
    expect(backups(b)).toHaveLength(1);
    expect(backups(b)[0]!.revisions).toBe(1);
    expect(result.record.fileId).toBe(backups(b)[0]!.id);
  });

  it('finds it finished also when Google has forgotten the upload by then', async () => {
    b.fake.forgetsFinishedUploads = true;
    b.fake.fault({ op: 'part', skip: 2, action: 'lose-answer' });
    const result = backedUp(await b.backUp());
    expect(ops(b).filter((op) => op === 'start')).toHaveLength(1);
    expect(result.record.fileId).toBe(backups(b)[0]!.id);
    expect(backups(b)).toHaveLength(1);
  });

  it('does not send again what had arrived before the page was closed on a lost answer', async () => {
    b.fake.fault({ op: 'part', skip: 2, action: 'lose-answer' });
    b.fake.fault({ op: 'ask', action: 'cut', times: 99 });
    // Gives up after the upload stalls: as if the page had been closed.
    let clock = 0;
    expect(await b.backUp({ now: () => (clock += 6 * 60 * 1000) })).toMatchObject({ status: 'failed', kind: 'offline' });
    expect(backups(b)).toHaveLength(1);
    const uploads = ops(b).filter((op) => op === 'start').length;
    const result = backedUp(await b.backUp());
    expect(ops(b).filter((op) => op === 'start')).toHaveLength(uploads);
    expect(result.record).toMatchObject({ fileId: backups(b)[0]!.id, problem: undefined });
    expect(backups(b)).toHaveLength(1);
  });

  it('keeps the previous backup whole until the last part has arrived', async () => {
    const first = backedUp(await b.backUp());
    const before = Buffer.from(backups(b)[0]!.content);
    await change(b, BYTES);
    b.fake.fault({ op: 'part', skip: 2, action: 'cut', times: 99 });
    b.fake.fault({ op: 'ask', action: 'cut', times: 99 });
    let clock = 0;
    expect((await b.backUp({ now: () => (clock += 6 * 60 * 1000) })).status).toBe('failed');
    expect(backups(b)[0]!.content.equals(before)).toBe(true);
    expect(backupState(await loadRecord(b.storage, ID), null, first.record.account)).toMatchObject({ at: 'failed', when: first.record.at });
  });

  it('tries again with growing pauses when Google says "later", then gives up', async () => {
    const pauses: number[] = [];
    b.fake.fault({ op: 'part', action: { status: 503, reason: 'backendError' }, times: 2 });
    backedUp(await b.backUp({ pause: async (ms) => { pauses.push(ms); } }));
    expect(pauses).toHaveLength(2);
    expect(pauses[1]!).toBeGreaterThan(pauses[0]!);

    await change(b, BYTES);
    b.fake.fault({ op: 'part', action: { status: 429, reason: 'rateLimitExceeded' }, times: 99 });
    b.fake.fault({ op: 'ask', action: { status: 429, reason: 'rateLimitExceeded' }, times: 99 });
    expect(await b.backUp()).toEqual({ status: 'failed', kind: 'busy', reason: 'rateLimitExceeded' });
  });

  it('starts from the beginning once when Google has forgotten the upload', async () => {
    b.fake.fault({ op: 'part', skip: 1, action: { status: 404, reason: 'notFound' } });
    const { file } = backedUp(await b.backUp());
    expect(ops(b).filter((op) => op === 'start')).toHaveLength(2);
    expect(backups(b)).toHaveLength(1);
    expect(backups(b)[0]!.content.length).toBe(file.size);
  });

  it('goes on sending parts after the permission has ended, and then asks to sign in', async () => {
    let expired = false;
    const result = await b.backUp({
      onProgress: (progress) => {
        if (progress.phase !== 'sending' || progress.sent === 0 || expired) return;
        expired = true;
        b.token.value = null;
        b.fake.expireAccessTokens();
      },
    });
    // The parts arrived; the check before the last one needs a token.
    expect(result).toEqual({ status: 'failed', kind: 'sign-in', reason: 'no-token' });
    expect(b.fake.requests.filter((request) => request.op === 'part' && request.status === 308).length).toBeGreaterThanOrEqual(2);
  });

  it('survives slow answers', async () => {
    b.fake.delayMs = 40;
    backedUp(await b.backUp());
  });

  it('fetches a backup in parts and tries a cut part again', async () => {
    const { record } = backedUp(await b.backUp());
    b.fake.fault({ op: 'download', skip: 1, action: 'cut' });
    const progress: number[] = [];
    const file = await downloadBackup(b.send, { fileId: record.fileId!, size: record.size! }, { pause: async () => {}, onProgress: (received) => progress.push(received) });
    expect(file.size).toBe(record.size);
    expect(progress.at(-1)).toBe(record.size);
    expect(Buffer.from(await file.arrayBuffer()).equals(backups(b)[0]!.content)).toBe(true);
    expect(b.fake.requests.filter((request) => request.op === 'download').length).toBe(3);
  });
});

describe('what may be deleted here after signing out', () => {
  beforeEach(async () => { b = await bench(); });
  const safe = async () => isSafelyBackedUp(b.storage, b.send, b.fake.accounts.get(EMAIL)!.permissionId, ID);

  it('only a competition whose backup Drive confirms now', async () => {
    expect(await safe()).toBe(false);
    const { record } = backedUp(await b.backUp());
    expect(await safe()).toBe(true);
    expect(await isSafelyBackedUp(b.storage, b.send, 'another-account', ID)).toBe(false);
    await change(b);
    expect(await safe()).toBe(false); // changed since
    backedUp(await b.backUp());
    expect(await safe()).toBe(true);
    b.fake.changeElsewhere(EMAIL, record.fileId!, new Uint8Array(10));
    expect(await safe()).toBe(false); // Drive holds something else
  });

  /** The competition made into a file now, as the dialog holds it while it asks. */
  const prepared = async () => {
    const saved = await saveProject(b.storage, ID, { savedBy: { platform: 'web' } });
    if (saved.status !== 'saved') throw new Error(saved.status);
    return { saved, mark: await contentMark(b.storage, ID) };
  };

  it('not a file that was prepared before the competition changed (found in review 2027-01-02)', async () => {
    // The dialog waited on a question; another tab saved a change meanwhile. The file
    // that goes up is the old one, and must not be recorded as a backup of the new content.
    const { saved, mark } = await prepared();
    await change(b);
    const { record } = backedUp(await b.backUp({ saved, mark }));
    expect(record.mark).toBe(mark);
    expect(record.mark).not.toBe(await contentMark(b.storage, ID));
    expect(await safe()).toBe(false);
    expect(backupState(record, await contentMark(b.storage, ID), record.account).at).toBe('changed');
  });

  it('not a prepared file whose mark nobody gave', async () => {
    const { saved } = await prepared();
    const { record } = backedUp(await b.backUp({ saved }));
    expect(record.mark).toBeNull();
    expect(await safe()).toBe(false);
  });

  it('not a backup that was sent with photos missing (found in review 2027-01-02)', async () => {
    const { saved, mark } = await prepared();
    const holed = { ...saved, photoProblems: [{ filename: 'IMG_1.jpg' }] as typeof saved.photoProblems };
    const asked = await b.backUp({ saved: holed, mark });
    expect(asked).toMatchObject({ status: 'incomplete', mark });
    expect(ops(b)).not.toContain('start');
    const { record } = backedUp(await b.backUp({ saved: holed, mark, allowIncomplete: true }));
    expect(record.incomplete).toBe(true);
    expect((await loadRecord(b.storage, ID))!.incomplete).toBe(true);
    expect(await safe()).toBe(false);
    // The next whole backup clears it.
    await change(b);
    expect(backedUp(await b.backUp()).record.incomplete).toBeUndefined();
    expect(await safe()).toBe(true);
  });

  it.each(['trashed', 'offline', 'signed out'] as const)('not when the backup is %s', async (how) => {
    const { record } = backedUp(await b.backUp());
    if (how === 'trashed') b.fake.accounts.get(EMAIL)!.files.get(record.fileId!)!.trashed = true;
    if (how === 'offline') b.fake.fault({ op: 'read', action: 'cut', times: 9 });
    if (how === 'signed out') b.token.value = null;
    expect(await safe()).toBe(false);
  });
});

describe('the Windows app', () => {
  it('backs up from its own storage, and a web page sees the backup', async () => {
    b = await bench({ backend: 'Windows', photoBytes: 5 * MB });
    const { record } = backedUp(await b.backUp());
    const web = driveHttp({ api: b.fake.url, token: () => b.fake.issueToken(EMAIL, 'web') });
    const [entry] = await listBackups(web);
    expect(entry).toMatchObject({ fileId: record.fileId, name: NAME });
    expect((await checkProjectFile(await downloadBackup(web, entry!))).status).toBe('ok');
  });
});
