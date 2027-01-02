/**
 * The description of the bridge (`src/bridge.ts`) against what the Windows app really
 * has: the preload script and the handlers of the main process. Both sides are the real
 * files; only Electron itself is a stand-in.
 *
 * Until 2026-12-30 three apps described the bridge, each a part of it and differently,
 * and nothing noticed a method that was missing on one side.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadBridge, startMainProcess } from '../../desktop/__tests__/support/mainProcess.js';
import type { ElectronBridge } from '../src/bridge';

/** The channel a method calls and how many arguments it takes, optional ones included. */
type Call<Args extends unknown[]> = readonly [channel: string, args: Required<Args>['length']];
/**
 * One entry for each member of `T`, so a method added to the description or removed from
 * it does not compile here. `local` calls no channel; `value` is not a method.
 */
type Table<T> = {
  [K in keyof T]-?: T[K] extends (...args: infer Args) => infer Result
    ? Result extends Promise<unknown> ? Call<Args> : 'local'
    : T[K] extends object ? Table<T[K]> : 'value';
};

const BRIDGE: Table<ElectronBridge> = {
  isElectron: 'value',
  platform: 'value',
  goHome: ['go-home', 0],
  navigateToApp: ['navigate-to-app', 2],
  openExternal: ['open-external', 1],
  getConfig: ['get-config', 1],
  setConfig: ['set-config', 2],
  setMenuLocale: ['set-menu-locale', 1],
  openMapboxSettings: ['open-mapbox-settings', 0],
  openMapySettings: ['open-mapy-settings', 0],
  onMapboxTokenSaved: 'local',
  saveMapImage: ['save-map-image', 3],
  savePdf: ['save-pdf', 3],
  saveKml: ['save-kml', 4],
  pickDirectory: ['pick-directory', 2],
  openPhotos: ['open-photos', 1],
  readPhotoFile: ['read-photo-file', 1],
  readClipboardPhotos: ['read-clipboard-photos', 0],
  getPathForFile: 'local',
  competitions: {
    list: ['competition-list', 0],
    library: ['competition-library', 0],
    create: ['competition-create', 3],
    setActive: ['competition-set-active', 1],
    setDiscipline: ['competition-set-discipline', 2],
    rename: ['competition-rename', 2],
    delete: ['competition-delete', 1],
    reportSaved: ['competition-report-saved', 2],
    cleanupCandidates: ['competition-cleanup-candidates', 0],
    setWorkingDir: ['competition-set-working-dir', 2],
    getWorkingDir: ['competition-get-working-dir', 1],
    addOpened: ['competition-add-opened', 1],
    removeUnfinished: ['competition-remove-unfinished', 1],
  },
  storage: {
    init: ['storage-init', 0],
    ensureSessionDirs: ['storage-ensure-session-dirs', 1],
    writeJSON: ['storage-write-json', 3],
    readJSON: ['storage-read-json', 2],
    readJSONResult: ['storage-read-json-result', 2],
    savePhotoFile: ['storage-save-photo', 4],
    getPhotoBlob: ['storage-get-photo', 2],
    deletePhotoFile: ['storage-delete-photo', 2],
    clearDirectory: ['storage-clear-directory', 1],
    deleteSessionDir: ['storage-delete-session', 1],
    getDirectoryHandle: ['storage-get-directory', 3],
    listDirectory: ['storage-list-directory', 1],
    getStorageStats: ['storage-get-stats', 0],
  },
  drive: {
    state: ['drive-state', 0],
    signIn: ['drive-sign-in', 2],
    cancelSignIn: ['drive-cancel-sign-in', 0],
    signOut: ['drive-sign-out', 0],
    disconnect: ['drive-disconnect', 0],
    request: ['drive-request', 1],
    askForBackup: ['drive-ask-backup', 0],
    takeBackupRequest: ['drive-take-backup-request', 0],
  },
  projectFile: {
    startSave: ['project-file-save-start', 3],
    writePart: ['project-file-save-write', 2],
    finishSave: ['project-file-save-finish', 1],
    abortSave: ['project-file-save-abort', 1],
    startOpen: ['project-file-open-start', 1],
    readPart: ['project-file-open-read', 3],
    closeOpened: ['project-file-open-close', 1],
    photoSize: ['storage-photo-size', 2],
    readPhotoPart: ['storage-read-photo-part', 4],
    freeSpace: ['storage-free-space', 0],
  },
  sample: {
    manifest: ['sample-manifest', 0],
    readFile: ['sample-read-file', 1],
    isPending: ['sample-is-pending', 1],
    clearPending: ['sample-clear-pending', 1],
  },
  recovery: {
    get: ['recovery-notices-get', 0],
    dismiss: ['recovery-notices-dismiss', 1],
  },
};

type Entry = 'value' | 'local' | readonly [channel: string, args: number];
const isGroup = (value: unknown): value is object => typeof value === 'object' && value !== null && !Array.isArray(value);
/** Every member with its dotted name, `competitions.list` for example. */
const members = (level: object, prefix = ''): Array<[name: string, member: unknown]> =>
  Object.entries(level).flatMap(([key, value]): Array<[string, unknown]> => (
    isGroup(value) ? members(value, `${prefix}${key}.`) : [[prefix + key, value]]));

const described = members(BRIDGE) as Array<[string, Entry]>;
const calls = described.flatMap(([name, entry]) => (typeof entry === 'string' ? [] : [[name, ...entry] as const]));

describe('the preload script', () => {
  const invoke = vi.fn(async (..._call: unknown[]): Promise<unknown> => 'answer');
  const on = vi.fn();
  const removeListener = vi.fn();
  const bridge = loadBridge({ invoke, on, removeListener }, { getPathForFile: () => '/photos/a.jpg' });
  const exposed = new Map(members(bridge));
  beforeEach(() => { vi.clearAllMocks(); });

  it('offers exactly what is described', () => {
    expect([...exposed.keys()].sort()).toEqual(described.map(([name]) => name).sort());
    for (const [name, entry] of described) {
      expect([name, typeof exposed.get(name) === 'function']).toEqual([name, entry !== 'value']);
    }
  });

  it.each(calls)('%s calls %s with all %i arguments and hands the answer back', async (name, channel, count) => {
    const args = Array.from({ length: count }, (_, i) => `argument ${i}`);
    const method = exposed.get(name) as (...given: unknown[]) => Promise<unknown>;
    expect(await method(...args, 'one too many')).toBe('answer');
    expect(invoke.mock.calls).toEqual([[channel, ...args]]);
  });

  it('listens for a saved map key until told to stop, and passes nothing on', () => {
    const told = vi.fn();
    const stop = bridge.onMapboxTokenSaved(told);
    const [channel, listener] = on.mock.calls[0];
    expect(channel).toBe('mapbox-token-saved');
    listener({}, 'secret');
    expect(told.mock.calls).toEqual([[]]);
    stop();
    expect(removeListener.mock.calls).toEqual([[channel, listener]]);
  });

  it('knows the path of a file, or says that there is none', () => {
    const file = new File([], 'a.jpg');
    expect(bridge.getPathForFile(file)).toBe('/photos/a.jpg');
    const refusing = loadBridge({ invoke, on, removeListener }, { getPathForFile: () => { throw new Error('no path'); } });
    expect(refusing.getPathForFile(file)).toBe('');
  });
});

describe('the main process', () => {
  let folder: string;
  beforeEach(() => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-bridge-'));
    for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  });
  afterEach(() => {
    vi.restoreAllMocks();
    fs.rmSync(folder, { recursive: true, force: true });
  });

  it('answers every described call, and nothing that is not described', async () => {
    const main = await startMainProcess({ userData: path.join(folder, 'user-data'), resourcesPath: folder });
    await main.invoke('storage-init'); // the start works in the folder until then
    expect(main.channels().sort()).toEqual(calls.map(([, channel]) => channel).sort());
  });
});
