/**
 * One contract, both backends (STO-18, ARC-14, PAR-MC-17; 2026-12-23).
 *
 * Every assertion below runs against the browser implementation (over an
 * in-memory OPFS) and the desktop one (over the real main-process file code on a
 * temporary directory). A caller must be able to tell "there is no file" from
 * "there is one, but it could not be read" the same way on both, because only
 * the first allows it to write a new file.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { wasCompetitionDeleted, withSessionLock } from '../src/competitionFolder';
import { ElectronStorage } from '../src/electronStorage';
import { OPFSStorage } from '../src/opfsStorage';
import type { SafeReadStorage, StorageHandles } from '../src/types';
import { createElectronBridge } from './support/electronBridge';
import { FakeBrowser, installLocks } from './support/fakeBrowser';
import { MemoryDirectory, installOpfs } from './support/inMemoryOpfs';

interface Backend {
  storage: SafeReadStorage;
  /** Put raw bytes at a path below the root, behind the storage's back. */
  putRaw(relPath: string, text: string): Promise<void>;
  /** Raw content of a file, or null when it does not exist. */
  readRaw(relPath: string): Promise<string | null>;
  /** Make an existing file fail to read although it exists. */
  makeUnreadable(relPath: string): Promise<void>;
  dispose(): void;
}

async function opfsBackend(): Promise<Backend> {
  const root = new MemoryDirectory();
  const uninstall = installOpfs(async () => root);
  return {
    storage: new OPFSStorage(),
    putRaw: async (p, text) => { await root.putText(p, text); },
    readRaw: (p) => root.text(p),
    makeUnreadable: async (p) => {
      const file = await root.getFileHandle(p);
      file.readError = new DOMException('The file could not be read', 'NotReadableError');
    },
    dispose: uninstall,
  };
}

async function electronBackend(): Promise<Backend> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-contract-'));
  window.electronAPI = createElectronBridge(root);
  const at = (p: string) => path.join(root, p);
  return {
    storage: new ElectronStorage(),
    putRaw: async (p, text) => {
      fs.mkdirSync(path.dirname(at(p)), { recursive: true });
      fs.writeFileSync(at(p), text);
    },
    readRaw: async (p) => (fs.existsSync(at(p)) ? fs.readFileSync(at(p), 'utf8') : null),
    // A directory in place of the file: reading it fails with EISDIR for every
    // user, whereas removed permissions would not stop a test run as root.
    makeUnreadable: async (p) => {
      fs.rmSync(at(p));
      fs.mkdirSync(at(p));
    },
    dispose: () => {
      delete window.electronAPI;
      fs.rmSync(root, { recursive: true, force: true });
    },
  };
}

describe.each([
  ['OPFS (web)', opfsBackend],
  ['Electron (desktop)', electronBackend],
])('storage contract: %s', (_name, createBackend) => {
  let backend: Backend;
  let storage: SafeReadStorage;
  let handles: StorageHandles;

  beforeEach(async () => {
    backend = await createBackend();
    storage = backend.storage;
    handles = await storage.init();
  });

  afterEach(() => backend.dispose());

  it('reads back what was written, on both read methods', async () => {
    const data = { name: 'Soutěž', nested: [1, null, { ok: true }] };
    await storage.writeJSON(handles.root, 'a.json', data);
    expect(await storage.readJSONResult(handles.root, 'a.json')).toEqual({ status: 'ok', data });
    expect(await storage.readJSON(handles.root, 'a.json')).toEqual(data);
  });

  it('reports a file that was never written as missing', async () => {
    expect(await storage.readJSONResult(handles.root, 'nope.json')).toEqual({ status: 'missing' });
    expect(await storage.readJSON(handles.root, 'nope.json')).toBeNull();
  });

  it.each([
    ['truncated', '{"competitions":[{"id":"comp-1"'],
    ['zero-length', ''],
  ])('reports a %s file as unreadable and hands over its text', async (_kind, text) => {
    await backend.putRaw('a.json', text);
    expect(await storage.readJSONResult(handles.root, 'a.json')).toEqual({
      status: 'unreadable',
      reason: 'parse',
      message: expect.any(String),
      text,
    });
    // The old method cannot say more than null; that is why it must not be used
    // to decide about overwriting.
    expect(await storage.readJSON(handles.root, 'a.json')).toBeNull();
  });

  it('reports a file that exists but cannot be read as unreadable, not missing', async () => {
    await backend.putRaw('a.json', '{}');
    await backend.makeUnreadable('a.json');
    // `toMatchObject`: only the browser also gives the name of the error.
    expect(await storage.readJSONResult(handles.root, 'a.json')).toMatchObject({
      status: 'unreadable',
      reason: 'io',
      message: expect.any(String),
    });
    expect(await storage.readJSON(handles.root, 'a.json')).toBeNull();
  });

  it('keeps a stored JSON null apart from a missing file', async () => {
    await backend.putRaw('a.json', 'null');
    expect(await storage.readJSONResult(handles.root, 'a.json')).toEqual({ status: 'ok', data: null });
  });

  it('does not touch a damaged file by reading it', async () => {
    await backend.putRaw('a.json', '{"half');
    await storage.readJSONResult(handles.root, 'a.json');
    await storage.readJSON(handles.root, 'a.json');
    expect(await backend.readRaw('a.json')).toBe('{"half');
  });

  it('returns the exact bytes of a stored photo', async () => {
    const { photos } = await storage.ensureSessionDirs('s1');
    const bytes = new Uint8Array([0xff, 0xd8, 0x00, 0x80, 0xff]);
    await storage.savePhotoFile(photos, 'p1', new File([bytes], 'p1.jpg', { type: 'image/jpeg' }));
    const stored = await storage.getPhotoBlob(photos, 'p1');
    expect(new Uint8Array(await stored.arrayBuffer())).toEqual(bytes);
  });

  it('raises NotFoundError for a missing directory and a missing photo', async () => {
    await expect(storage.getDirectoryHandle(handles.root, 'nope')).rejects.toMatchObject({
      name: 'NotFoundError',
    });
    const { photos } = await storage.ensureSessionDirs('s1');
    await expect(storage.getPhotoBlob(photos, 'nope')).rejects.toMatchObject({
      name: 'NotFoundError',
    });
  });

  // A yes closes the user's work, so everything uncertain has to be a no (2026-12-28).
  it.each<[string, boolean, string | null, string[]]>([
    ['listed', false, '{"competitions":[{"id":"c1"}]}', ['session.json']],
    ['listed, although its delete stopped half way', false, '{"competitions":[{"id":"c1"}]}', ['photos/a.jpg']],
    ['not listed, but its session is there', false, '{"competitions":[]}', ['session.json']],
    ['not listed and its folder has no session', true, '{"competitions":[]}', ['photos/a.jpg']],
    ['not listed and without a folder', true, '{"competitions":[{"id":"other"}]}', []],
    ['in a damaged list', false, '{"competitions":[', []],
    ['in a list that is missing', false, null, []],
    ['not listed, and its map was only opened', true, '{"competitions":[]}', ['corridors/session.json']],
  ])('tells whether a competition was deleted: %s', async (_case, deleted, index, files) => {
    if (index !== null) await backend.putRaw('competitions-index.json', index);
    for (const file of files) await backend.putRaw(`competitions/c1/${file}`, '{}');
    expect(await wasCompetitionDeleted(storage, handles.root, 'c1')).toBe(deleted);
  });

  // An old bookmark made such folders, and people worked in them.
  it.each(['{"markers":[{"id":"m1"}]}', '{"damaged'])('does not call a map with work deleted: %s', async (map) => {
    await backend.putRaw('competitions-index.json', '{"competitions":[]}');
    await backend.putRaw('competitions/c1/corridors/session.json', map);
    expect(await wasCompetitionDeleted(storage, handles.root, 'c1')).toBe(false);
  });
});

describe('withSessionLock', () => {
  afterEach(() => { vi.unstubAllGlobals(); });

  it('asks the browser for the lock of that one competition and returns the result', async () => {
    const request = vi.fn((_name: string, _options: LockOptions, run: () => Promise<unknown>) => run());
    vi.stubGlobal('navigator', { locks: { request } });
    expect(await withSessionLock('c1', async () => 7)).toBe(7);
    expect(request.mock.calls.map(([name]) => name)).toEqual(['airq-session-c1']);
  });

  it('runs without locks where the browser has none, and passes a failure on', async () => {
    vi.stubGlobal('navigator', {});
    expect(await withSessionLock('c1', async () => 7)).toBe(7);
    await expect(withSessionLock('c1', async () => { throw new Error('disk full'); })).rejects.toThrow('disk full');
  });
});

describe('withSessionLock and a tab that hangs (2026-12-29)', () => {
  let undo = () => {};
  afterEach(() => { undo(); vi.useRealTimers(); });

  it('fails after a while instead of waiting for ever', async () => {
    vi.useFakeTimers();
    const browser = new FakeBrowser();
    undo = installLocks(browser.open('A'));
    void browser.open('hung').locks.request('airq-session-c1', () => new Promise(() => {}));
    const run = vi.fn(async () => {});
    const failed = expect(withSessionLock('c1', run)).rejects.toMatchObject({ name: 'TimeoutError' });
    await vi.advanceTimersByTimeAsync(10_000);
    await failed;
    // Not later either, when the caller has already said that it failed.
    expect(run).not.toHaveBeenCalled();
    expect(browser.queue).toEqual([]);
  });

  it('lets a run that has begun take longer than that', async () => {
    vi.useFakeTimers();
    undo = installLocks(new FakeBrowser().open('A'));
    const long = withSessionLock('c1', () => new Promise((done) => setTimeout(() => done('done'), 60_000)));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(await long).toBe('done');
  });
});

describe('ElectronStorage.readJSONResult when the call itself fails', () => {
  afterEach(() => { delete window.electronAPI; });

  it('is unreadable, never missing (bridge absent)', async () => {
    delete window.electronAPI;
    expect(await new ElectronStorage().readJSONResult({ path: '/x' }, 'a.json')).toMatchObject({
      status: 'unreadable',
      reason: 'io',
    });
  });
});
