/** The small rules: names, what is believed of an answer, what is believed of a stored record. */
import { describe, expect, it } from 'vitest';
import { driveAbout, driveFile, failureOf, isDriveId, reasonOf } from '../src/answers';
import { webClientId } from '../src/config';
import { isUploadAddress } from '../src/driveHttp';
import { backupFileName, BACKUP_FOLDER_NAME, driveAddress, fitProperty, isCode, newCode, newRun } from '../src/names';
import { readRecord, type BackupRecord } from '../src/record';
import { backupState } from '../src/state';
import { DriveError, type DriveFile } from '../src/types';

const FILE = {
  id: '1AbCdEfGhIjKlMnOp', name: 'AirQ záloha K7M2.zip', mimeType: 'application/zip', size: '1234', modifiedTime: '2027-01-01T14:02:00.000Z',
  trashed: false, shared: false, ownedByMe: true, headRevisionId: 'rev1',
  appProperties: { airq: 'backup', code: 'K7M2', name: 'Plzeň', format: '3', from: 'web', run: 'a'.repeat(24) },
};

describe('names on Drive', () => {
  it('say nothing about a competition and are the same in every language', () => {
    expect(backupFileName('K7M2')).toBe('AirQ záloha K7M2.zip');
    expect(BACKUP_FOLDER_NAME).toBe('AirQ zálohy');
  });

  it('a code has four characters that cannot be mistaken for one another', () => {
    for (let at = 0; at < 200; at++) expect(newCode()).toMatch(/^[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{4}$/);
    expect(newCode(() => new Uint8Array([0, 255, 31, 7]))).toHaveLength(4);
    expect(isCode('K7M2')).toBe(true);
    for (const wrong of ['k7m2', 'K7M', 'K7M22', 'K7M1', 'K7M0', '../a', 7, null]) expect(isCode(wrong)).toBe(false);
    expect(newRun()).toMatch(/^[0-9a-f]{24}$/);
    expect(newRun()).not.toBe(newRun());
  });

  it('a private field never exceeds the 124 bytes Drive takes, and is never cut inside a character', () => {
    const bytes = (text: string) => new TextEncoder().encode(text).length;
    expect(fitProperty('name', 'Plzeň')).toBe('Plzeň');
    for (const long of ['ž'.repeat(200), 'a'.repeat(200), '🛩️'.repeat(60), `${'a'.repeat(119)}ž`]) {
      const cut = fitProperty('name', long);
      expect(bytes(cut) + bytes('name')).toBeLessThanOrEqual(124);
      expect(long.startsWith(cut)).toBe(true);
      expect(cut).not.toContain('\uFFFD');
    }
    expect(bytes(fitProperty('name', 'a'.repeat(200)))).toBe(120);
  });

  it('an address in Drive is made here and encodes what it is given', () => {
    expect(driveAddress({ id: 'abc_DEF-123', isFolder: false })).toBe('https://drive.google.com/file/d/abc_DEF-123/view');
    expect(driveAddress({ id: 'a/../b?x', isFolder: true })).toBe('https://drive.google.com/drive/folders/a%2F..%2Fb%3Fx');
  });

  it('only something shaped like a client id switches the feature on', () => {
    const id = '1234567890-abc123.apps.googleusercontent.com';
    expect(webClientId({ VITE_GOOGLE_CLIENT_ID_WEB: id })).toBe(id);
    for (const wrong of [undefined, '', ' ', 'true', `${id} `, 'GOCSPX-secret', `https://${id}`, 42]) expect(webClientId({ VITE_GOOGLE_CLIENT_ID_WEB: wrong })).toBeNull();
    expect(webClientId({})).toBeNull();
  });
});

describe('an answer of Drive', () => {
  it('is taken field by field', () => {
    expect(driveFile(FILE)).toEqual({
      id: FILE.id, name: FILE.name, isFolder: false, size: 1234, modifiedTime: FILE.modifiedTime, trashed: false, exposed: false, limited: false, revision: 'rev1',
      props: { code: 'K7M2', name: 'Plzeň', format: '3', from: 'web', run: 'a'.repeat(24) },
    });
  });

  it('counts as private only when it says so in so many words', () => {
    const exposed = (change: object) => driveFile({ ...FILE, ...change }).exposed;
    expect(exposed({})).toBe(false);
    for (const change of [{ shared: true }, { shared: undefined }, { shared: 'false' }, { ownedByMe: false }, { ownedByMe: undefined }, { driveId: '0AAbbCCddEEffGGhh' }]) {
      expect(exposed(change)).toBe(true);
    }
  });

  it.each([
    ['no id', { id: undefined }], ['an id with a path in it', { id: '../../etc/passwd' }], ['an id that is too short', { id: 'abc' }],
    ['a size that is no number', { size: '12x' }], ['a negative size', { size: '-1' }], ['a size as a number', { size: 12 }],
    ['no word on whether it is in the bin', { trashed: undefined }], ['a bin flag that is no yes or no', { trashed: 'false' }],
    ['no date', { modifiedTime: undefined }], ['a date that is none', { modifiedTime: 'yesterday' }],
  ])('is refused with %s', (_what, change) => {
    expect(() => driveFile({ ...FILE, ...change })).toThrowError(DriveError);
  });

  it.each([null, undefined, 'text', 7, []])('is refused when it is %j', (raw) => {
    expect(() => driveFile(raw)).toThrowError(DriveError);
    expect(() => driveAbout(raw)).toThrowError(DriveError);
  });

  it('drops private fields that are not what the app writes', () => {
    const { props } = driveFile({ ...FILE, appProperties: { code: '<script>', name: 'x'.repeat(125), format: 'three', from: 'mars', run: 'DROP TABLE' } });
    expect(props).toEqual({});
    expect(driveFile({ ...FILE, appProperties: 'text' }).props).toEqual({});
  });

  it('knows a folder by its type and gives it no size', () => {
    expect(driveFile({ ...FILE, mimeType: 'application/vnd.google-apps.folder', size: undefined, inheritedPermissionsDisabled: true })).toMatchObject({ isFolder: true, size: 0, limited: true });
  });

  it('reads the account and its room, with or without a limit', () => {
    const about = { user: { emailAddress: 'jana@example.com', permissionId: '0123456789' }, storageQuota: { limit: '1000', usage: '400' } };
    expect(driveAbout(about)).toEqual({ accountId: '0123456789', email: 'jana@example.com', limit: 1000, usage: 400 });
    expect(driveAbout({ ...about, storageQuota: { usage: '400' } }).limit).toBeNull();
    expect(() => driveAbout({ ...about, storageQuota: { limit: 'lots', usage: '400' } })).toThrowError(DriveError);
    expect(() => driveAbout({ ...about, user: {} })).toThrowError(DriveError);
  });

  it('turns an error into what the app does about it, and keeps only a reason made of letters', () => {
    expect(failureOf(401, 'authError')).toBe('sign-in');
    expect(failureOf(404, 'notFound')).toBe('gone');
    expect(failureOf(410, undefined)).toBe('gone');
    expect(failureOf(403, 'storageQuotaExceeded')).toBe('full');
    const busy: Array<[number, string | undefined]> = [[429, undefined], [500, undefined], [503, 'backendError'], [403, 'rateLimitExceeded'], [403, 'userRateLimitExceeded']];
    for (const [status, reason] of busy) expect(failureOf(status, reason)).toBe('busy');
    expect(failureOf(403, 'insufficientFilePermissions')).toBe('refused');
    expect(reasonOf({ error: { errors: [{ reason: 'notFound' }] } })).toBe('notFound');
    // A message could carry the name of a file; only the short word is ever kept.
    for (const odd of [{ error: { errors: [{ reason: 'File Plzeň.zip not found' }] } }, { error: { message: 'x' } }, null, 'text']) expect(reasonOf(odd)).toBeUndefined();
    expect(isDriveId('abc_DEF-123')).toBe(true);
  });
});

describe('the address of an upload', () => {
  const api = 'https://www.googleapis.com';

  it('is taken for a new file and for a new version of one', () => {
    expect(isUploadAddress(api, `${api}/upload/drive/v3/files?uploadType=resumable&upload_id=xa298sd_sdlkj2`)).toBe(true);
    expect(isUploadAddress(api, `${api}/upload/drive/v3/files/1AbCdEfGhIjKlMnOp?uploadType=resumable&upload_id=xa298sd_sdlkj2`)).toBe(true);
  });

  it.each([
    'https://www.googleapis.com.example.com/upload/drive/v3/files?upload_id=x',
    'https://example.com/upload/drive/v3/files?upload_id=x',
    'http://www.googleapis.com/upload/drive/v3/files?upload_id=x',
    'https://www.googleapis.com/upload/drive/v3/files',
    'https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable',
    'https://www.googleapis.com/upload/drive/v3/files/a/b?upload_id=x',
    'https://www.googleapis.com/upload/drive/v3/files/../../x?upload_id=x',
    'https://www.googleapis.com/upload/drive/v3/filesystem?upload_id=x',
    'https://www.googleapis.com/drive/v3/files/1AbCdEfGhIjKlMnOp/permissions?upload_id=x',
    'https://www.googleapis.com/upload/drive/v3/files#?upload_id=x',
  ])('is refused as %s: the whole competition would go there', (address) => {
    expect(isUploadAddress(api, address)).toBe(false);
  });
});

describe('the record kept next to a competition', () => {
  const record: BackupRecord = { v: 1, account: '0123456789', fileId: FILE.id, code: 'K7M2', run: 'a'.repeat(24), at: FILE.modifiedTime, size: 1234, mark: 'abcd1234' };

  it('is read back as it was written', () => {
    const full = { ...record, beside: { at: FILE.modifiedTime, from: 'windows' as const }, pending: { run: 'b'.repeat(24), mark: 'ffff', code: 'ABCD', fileId: null }, problem: 'failed' as const };
    expect(readRecord(JSON.parse(JSON.stringify(full)))).toEqual(full);
  });

  it.each([null, 'text', {}, { ...record, v: 2 }, { ...record, account: '' }, { ...record, code: 'k7m2' }])('is no record when it is %j', (raw) => {
    expect(readRecord(raw)).toBeNull();
  });

  it('drops single fields that somebody has tampered with', () => {
    expect(readRecord({ ...record, fileId: '../x', run: 'zz', at: 'never', size: -5, mark: 7, problem: 'hacked', pending: { run: 'x' }, beside: { at: 5 } }))
      .toEqual({ v: 1, account: record.account, fileId: null, code: 'K7M2', run: null, at: null, size: null, mark: null });
  });

  it('gives every state of the start page', () => {
    const onDrive = driveFile(FILE) as DriveFile;
    const state = (change: Partial<BackupRecord>, mark: string | null = record.mark, account: string | null = record.account, file?: DriveFile | null) =>
      backupState({ ...record, ...change }, mark, account, file).at;
    expect(backupState(null, null, null).at).toBe('local');
    expect(state({})).toBe('backed-up');
    expect(state({}, null)).toBe('backed-up'); // not known counts as unchanged
    expect(state({}, 'other')).toBe('changed');
    expect(state({}, record.mark, 'another')).toBe('other-account');
    expect(state({}, record.mark, null)).toBe('backed-up'); // nobody signed in: what this computer knows
    expect(state({ problem: 'failed' })).toBe('failed');
    expect(state({ problem: 'full' })).toBe('failed');
    expect(state({ problem: 'exposed' })).toBe('exposed');
    expect(state({ problem: 'gone' })).toBe('gone');
    expect(state({}, record.mark, record.account, null)).toBe('gone');
    expect(state({}, record.mark, record.account, { ...onDrive, trashed: true })).toBe('gone');
    expect(state({}, record.mark, record.account, onDrive)).toBe('backed-up');
    expect(state({}, record.mark, record.account, { ...onDrive, props: { ...onDrive.props, run: 'c'.repeat(24) } })).toBe('newer');
    // Changed on both computers: the next backup keeps both, so "changed" and not "newer".
    expect(state({}, 'other', record.account, { ...onDrive, props: { ...onDrive.props, run: 'c'.repeat(24) } })).toBe('changed');
    expect(state({ fileId: null, at: null })).toBe('local');
    expect(backupState({ ...record, fileId: null, at: null, problem: 'full' }, null, record.account)).toEqual({ at: 'failed', when: null, reason: 'full' });
  });
});
