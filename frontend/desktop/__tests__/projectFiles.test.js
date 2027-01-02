// A whole competition in one file: the channels of the main process for it, over the real
// preload bridge and on a real directory (see support/mainProcess.js).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import os from 'node:os';
import path from 'node:path';
import { startMainProcess } from './support/mainProcess.js';

const require = createRequire(import.meta.url);
const { projectFileName } = require('../lib/projectFiles');

const A = 'comp-1790000000000-aaaaaa';
const NEW = 'comp-1799000000000-cccccc';
const AT = '2026-12-29T10:00:00.000Z';

let tmp;
let root;
let main;
let api;
let target;

const readIndex = () => JSON.parse(fs.readFileSync(path.join(root, 'competitions-index.json'), 'utf8'));
const readConfig = () => JSON.parse(fs.readFileSync(path.join(tmp, 'user-data', 'config.json'), 'utf8'));
const folderOf = (id) => path.join(root, 'competitions', id);
const note = (...ids) => fs.writeFileSync(path.join(root, 'opening-projects.json'), JSON.stringify({ ids }));
/** A competition folder; `whole` says whether the editor's session is there. */
function putFolder(id, whole = true) {
  fs.mkdirSync(path.join(folderOf(id), 'photos'), { recursive: true });
  fs.writeFileSync(path.join(folderOf(id), 'photos', 'p1.jpg'), 'JPEG-photo');
  if (whole) fs.writeFileSync(path.join(folderOf(id), 'session.json'), '{"competition_name":"ze souboru"}');
}
const entry = (over = {}) => ({ id: NEW, name: 'Závod', discipline: 'precision', createdAt: AT, lastModified: AT, photoCount: 2, isActive: true, ...over });

beforeEach(async () => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-project-'));
  root = path.join(tmp, 'user-data', 'photo-sessions');
  for (const dir of [root, path.join(tmp, 'resources'), path.join(tmp, 'race'), path.join(tmp, 'user-data', 'documents')]) fs.mkdirSync(dir, { recursive: true });
  putFolder(A);
  fs.writeFileSync(path.join(root, 'competitions-index.json'), JSON.stringify({
    competitions: [{ ...entry({ id: A, name: 'Doma' }), workingDir: path.join(tmp, 'race') }], activeCompetitionId: A, version: 1,
  }));
  target = path.join(tmp, 'race', 'soubor.zip');
  for (const level of ['error', 'warn', 'log']) vi.spyOn(console, level).mockImplementation(() => {});
  main = await startMainProcess({ userData: path.join(tmp, 'user-data'), resourcesPath: path.join(tmp, 'resources') });
  api = main.bridge();
  main.user.saveFile = async () => ({ filePath: target });
});
afterEach(async () => {
  await api.goHome(); // closes the files a test has left open
  await main.invoke('storage-init');
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe('writing a project file', () => {
  it('offers the working folder and a readable name, and writes the parts in order', async () => {
    const asked = [];
    main.user.saveFile = async (options) => { asked.push(options); return { filePath: target }; };
    const started = await api.projectFile.startSave('Závod: Příbram 2026-12-29.zip', 6, A);
    expect(started).toMatchObject({ status: 'ready', fileName: 'soubor.zip' });
    expect(asked[0].defaultPath).toBe(path.join(tmp, 'race', 'Závod- Příbram 2026-12-29.zip'));
    expect(fs.existsSync(target)).toBe(false); // nothing under the real name before it is whole
    expect(await api.projectFile.writePart(started.token, new Uint8Array([1, 2, 3]))).toEqual({ status: 'written' });
    await api.projectFile.writePart(started.token, new Uint8Array([4, 5, 6]));
    expect(await api.projectFile.finishSave(started.token)).toBe(target);
    expect([...fs.readFileSync(target)]).toEqual([1, 2, 3, 4, 5, 6]);
    expect(fs.readdirSync(path.dirname(target))).toEqual(['soubor.zip']);
  });

  it('starts in Documents without a working folder, also when the list cannot be read', async () => {
    const asked = [];
    main.user.saveFile = async (options) => { asked.push(path.dirname(options.defaultPath)); return {}; };
    expect(await api.projectFile.startSave('a.zip', 1, 'comp-unknown')).toEqual({ status: 'cancelled' });
    fs.rmSync(path.join(root, 'competitions-index.json'));
    fs.mkdirSync(path.join(root, 'competitions-index.json'));
    await api.projectFile.startSave('a.zip', 1, A);
    expect(asked).toEqual(Array(2).fill(path.join(tmp, 'user-data', 'documents')));
  });

  it('leaves the earlier file as it was when the save is given up, fails or the page leaves', async () => {
    fs.writeFileSync(target, 'dřívější záloha');
    const attempts = [
      (token) => api.projectFile.abortSave(token),
      (token) => expect(api.projectFile.finishSave(token)).rejects.toThrow(/Less content/),
      (token) => expect(api.projectFile.writePart(token, new Uint8Array(9))).rejects.toThrow(/More content/),
      (token) => expect(api.projectFile.writePart(token, 'text')).rejects.toThrow(/Invalid part/),
      () => api.goHome(),
      // Ctrl+R, which goes around `openPage` (review of 2026-12-29), and a crashed page.
      () => main.windows[0].reload(),
      () => main.windows[0].webContents.events.get('render-process-gone')(),
      () => api.projectFile.startSave('b.zip', 4, A).then(({ token }) => api.projectFile.abortSave(token)),
    ];
    for (const giveUp of attempts) {
      const { token } = await api.projectFile.startSave('a.zip', 4, A);
      await api.projectFile.writePart(token, new Uint8Array([1, 2]));
      await giveUp(token);
      expect(fs.readFileSync(target, 'utf8')).toBe('dřívější záloha');
      await vi.waitFor(() => expect(fs.readdirSync(path.dirname(target))).toEqual(['soubor.zip']));
      await expect(api.projectFile.writePart(token, new Uint8Array([3]))).rejects.toThrow(/no longer open/);
    }
  });

  it('goes on when only a frame loads or the address gets an anchor', async () => {
    const { token } = await api.projectFile.startSave('a.zip', 4, A);
    main.windows[0].navigate({ isMainFrame: false });
    main.windows[0].navigate({ isSameDocument: true });
    expect(await api.projectFile.writePart(token, new Uint8Array(4))).toEqual({ status: 'written' });
    expect(await api.projectFile.finishSave(token)).toBe(target);
  });

  it('starts nothing for a page that went away while the native window was open', async () => {
    fs.writeFileSync(target, 'dřívější záloha');
    const answerAfterReload = async (answer) => { main.windows[0].reload(); return answer; };
    main.user.saveFile = () => answerAfterReload({ filePath: target });
    expect(await api.projectFile.startSave('a.zip', 4, A)).toEqual({ status: 'cancelled' });
    main.user.pickFile = () => answerAfterReload({ canceled: false, filePaths: [target] });
    expect(await api.projectFile.startOpen(A)).toEqual({ canceled: true });
    expect(fs.readdirSync(path.dirname(target))).toEqual(['soubor.zip']);
  });

  it('says how much room there is before it writes anything', async () => {
    vi.spyOn(fs.promises, 'statfs').mockResolvedValue({ bavail: 3, bsize: 1000 });
    expect(await api.projectFile.startSave('a.zip', 5000, A)).toEqual({ status: 'not-enough-space', neededBytes: 5000, freeBytes: 3000 });
    expect(fs.readdirSync(path.dirname(target))).toEqual([]);
    expect(await api.projectFile.freeSpace()).toBe(3000);
    fs.promises.statfs.mockRejectedValue(new Error('ENOSYS'));
    expect(await api.projectFile.freeSpace()).toBeNull();
    expect(await api.projectFile.startSave('a.zip', 5000, A)).toMatchObject({ status: 'ready' });
  });

  it('a disk that fills up meanwhile is a full disk, and the unfinished file is gone', async () => {
    const open = fs.promises.open.bind(fs.promises);
    vi.spyOn(fs.promises, 'open').mockImplementation(async (...args) => {
      const handle = await open(...args);
      handle.write = async () => { throw Object.assign(new Error('ENOSPC: no space left'), { code: 'ENOSPC' }); };
      return handle;
    });
    const { token } = await api.projectFile.startSave('a.zip', 4, A);
    expect(await api.projectFile.writePart(token, new Uint8Array(4))).toMatchObject({ status: 'not-enough-space', neededBytes: 4 });
    expect(fs.readdirSync(path.dirname(target))).toEqual([]);
  });

  it.each([
    ['Rallye Příbram 2026-12-29.zip', 'Rallye Příbram 2026-12-29.zip'],
    ['..\\..\\Windows\\x', 'Windows-x.zip'], ['../../etc/passwd', 'etc-passwd.zip'], ['nul.zip', '_nul.zip'],
    ['.zip', 'airq.zip'], ['   ', 'airq.zip'], [undefined, 'airq.zip'], [`${'d'.repeat(500)}.zip`, `${'d'.repeat(120)}.zip`],
  ])('suggests a safe name for %s', (given, expected) => {
    expect(projectFileName(given)).toBe(expected);
  });
});

describe('reading a project file', () => {
  it('reads what the user picked, in parts, and nothing after it is closed', async () => {
    fs.writeFileSync(target, 'PK-content');
    main.user.pickFile = async ({ defaultPath }) => ({ canceled: false, filePaths: [path.join(defaultPath, 'soubor.zip')] });
    const file = await api.projectFile.startOpen(A);
    expect(file).toMatchObject({ canceled: false, name: 'soubor.zip', size: 10 });
    expect(Buffer.from(await api.projectFile.readPart(file.token, 3, 7)).toString()).toBe('content');
    for (const [from, length] of [[-1, 2], [9, 2], [0, 0], [0, 1.5], [0, 1e9], ['0', 1]]) {
      await expect(api.projectFile.readPart(file.token, from, length)).rejects.toThrow(/Invalid part/);
    }
    await api.projectFile.closeOpened(file.token);
    await expect(api.projectFile.readPart(file.token, 0, 1)).rejects.toThrow(/no longer open/);
  });

  it('gives back less when the file was cut meanwhile', async () => {
    fs.writeFileSync(target, 'PK-content');
    main.user.pickFile = async () => ({ canceled: false, filePaths: [target] });
    const { token } = await api.projectFile.startOpen(A);
    fs.truncateSync(target, 4);
    expect(await api.projectFile.readPart(token, 0, 10)).toHaveLength(4);
  });

  it('a cancelled window is no file', async () => {
    expect(await api.projectFile.startOpen(A)).toEqual({ canceled: true });
  });
});

describe('photos in parts', () => {
  it('gives the size and any part of a stored photo, and nothing outside the storage', async () => {
    const photos = path.join(folderOf(A), 'photos');
    expect(await api.projectFile.photoSize(photos, 'p1')).toBe(10);
    expect(Buffer.from(await api.projectFile.readPhotoPart(photos, 'p1', 5, 100)).toString()).toBe('photo');
    await expect(api.projectFile.photoSize(photos, 'p2')).rejects.toThrow(/NotFound:/);
    await expect(api.projectFile.photoSize(tmp, 'p1')).rejects.toThrow(/outside storage/);
    await expect(api.projectFile.readPhotoPart(photos, 'p1', 0, 1e9)).rejects.toThrow(/Invalid part/);
  });
});

describe('the list of an opened competition', () => {
  it('adds a finished one, makes it the active one and keeps the others', async () => {
    putFolder(NEW);
    const added = await api.competitions.addOpened({ ...entry(), workingDir: '\\\\evil\\share', extra: 1 });
    expect(added).toEqual(entry());
    expect(readIndex()).toMatchObject({ activeCompetitionId: NEW, competitions: [{ id: A, isActive: false }, entry()] });
    expect(readIndex().competitions[1]).not.toHaveProperty('workingDir');
    expect(readConfig().activeCompetitionId).toBe(NEW);
    // Again, for example after a list that was rebuilt meanwhile: still once.
    await api.competitions.addOpened(entry({ discipline: undefined }));
    expect(readIndex().competitions.map((c) => c.id)).toEqual([A, NEW]);
    expect(readIndex().competitions[1]).not.toHaveProperty('discipline');
  });

  it.each([
    ['no object', null], ['an id with a path', entry({ id: 'comp-../../x' })], ['an id of something else', entry({ id: 'sessions' })],
    ['no name', entry({ name: ' ' })], ['a long name', entry({ name: 'x'.repeat(61) })], ['an unknown discipline', entry({ discipline: 'glider' })], ['an unknown class', entry({ discipline: 'ul', ulClass: 'C' })],
    ['no date', entry({ createdAt: 'včera' })], ['a negative count', entry({ photoCount: -1 })],
  ])('refuses an entry with %s', async (_what, bad) => {
    putFolder(NEW);
    const before = readIndex();
    await expect(api.competitions.addOpened(bad)).rejects.toThrow(/Invalid/);
    expect(readIndex()).toEqual(before);
  });

  it('refuses a competition that is not finished', async () => {
    await expect(api.competitions.addOpened(entry())).rejects.toThrow(/not finished/);
    putFolder(NEW, false);
    await expect(api.competitions.addOpened(entry())).rejects.toThrow(/not finished/);
    expect(readIndex().competitions.map((c) => c.id)).toEqual([A]);
  });

  it('takes out only a competition whose opening was given up', async () => {
    // The list of a page from before 2026-12-29 may hold one that is not finished.
    putFolder(NEW, false);
    const index = readIndex();
    fs.writeFileSync(path.join(root, 'competitions-index.json'), JSON.stringify({ ...index, competitions: [...index.competitions, entry()], activeCompetitionId: NEW }));
    await expect(api.competitions.removeUnfinished(NEW)).rejects.toThrow(/not one that is being opened/);
    note(A, NEW);
    await expect(api.competitions.removeUnfinished(A)).rejects.toThrow(/not one that is being opened/); // it is whole
    await expect(api.competitions.removeUnfinished('../x')).rejects.toThrow(/Invalid/);
    await api.setConfig('locale', 'cz');
    await api.competitions.removeUnfinished(NEW);
    expect(readIndex()).toMatchObject({ activeCompetitionId: A, competitions: [{ id: A, isActive: true }] });
    expect(readIndex().competitions).toHaveLength(1);
    await api.competitions.removeUnfinished(NEW); // twice is no error
  });
});
