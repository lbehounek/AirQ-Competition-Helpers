/**
 * The account of the Windows app, over the real code of its main process (the sign-in in
 * the "system browser", the tokens, the closed list of requests), against the stand-in
 * for Google. And the whole way of a competition: backed up on the web, opened in
 * Windows, changed there, and back.
 */
import { createRequire } from 'node:module';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { DriveBridge } from '@airq/shared-platform';
import type { DirectoryHandle } from '@airq/shared-storage';
import { checkProjectFile } from '@airq/shared-project-file';
import { BACKENDS, type Backend } from '../../shared-project-file/__tests__/support/backends';
import { store } from '../../shared-project-file/__tests__/support/competitions';
import { backUp, bridgeFetch, createWindowsAccount, downloadBackup, driveHttp, listBackups, type DriveAccount } from '../src/index';
import { startFakeGoogle, type FakeGoogle } from '../testing/index';
import { backedUp, competition, EMAIL, ID, NAME } from './support/drive';

const require = createRequire(import.meta.url);
const { standInEndpoints } = require('../../desktop/lib/driveClient.js');
const { signInWithGoogle } = require('../../desktop/lib/driveOAuth.js');
const { createDriveTokens } = require('../../desktop/lib/driveTokens.js');
const { createDriveGate } = require('../../desktop/lib/driveGate.js');

let fake: FakeGoogle;
let place: Backend | null;
/** What the main process has kept "on the disk". */
let kept: string | null;
/** Set to play a computer without a connection. */
let offline: boolean;
let opened: string[];

/**
 * The main process of the app, as far as the backup goes: the same modules main.js
 * wires together, with the stand-in in the place of Google and of the browser.
 */
function mainProcess({ canRemember = true } = {}): DriveBridge {
  const endpoints = standInEndpoints(fake.url, false);
  const client = { clientId: fake.clients.desktop.id, clientSecret: fake.clients.desktop.secret };
  const reach: typeof fetch = (address, init) => (offline ? Promise.reject(new TypeError('fetch failed')) : fetch(address, init));
  const vault = { available: async () => canRemember, save: async (token: string) => { kept = canRemember ? token : null; return canRemember; }, load: async () => kept, clear: () => { kept = null; return true; } };
  const tokens = createDriveTokens({ client, endpoints, fetch: reach, vault });
  const gate = createDriveGate({ endpoints, tokens, fetch: reach, log: { warn() {} } });
  const ready: Promise<unknown> = tokens.restore();
  let waiting: AbortController | null = null;
  let asked = false;
  return {
    state: async () => { await ready; return { signedIn: tokens.isSignedIn(), remembered: tokens.isRemembered(), canRemember }; },
    async signIn(remember, locale) {
      waiting = new AbortController();
      const result = await signInWithGoogle({
        client, endpoints, fetch: reach, locale, signal: waiting.signal,
        // The browser: it follows Google back to the address the app listens on.
        openBrowser: async (address: string) => { opened.push(address); await fetch(address); },
      });
      if (result.status !== 'signed-in') return result;
      await tokens.adopt(result.tokens, remember);
      return { status: 'signed-in', remembered: tokens.isRemembered() };
    },
    cancelSignIn: async () => waiting?.abort(),
    signOut: async () => { gate.forgetUploads(); tokens.forget(); },
    disconnect: async () => tokens.revoke(),
    // As over the bridge of Electron: what arrives is a copy.
    request: async (request) => structuredClone(await gate.request(structuredClone(request))),
    askForBackup: async () => { asked = true; },
    takeBackupRequest: async () => { const was = asked; asked = false; return was; },
  };
}

const signedIn = async (account: DriveAccount) => vi.waitFor(() => expect(account.getState().status).toBe('signed-in'));

beforeEach(async () => {
  fake = await startFakeGoogle({ account: EMAIL });
  fake.secrets.add(NAME);
  fake.secrets.add('Plze');
  place = null;
  kept = null;
  offline = false;
  opened = [];
});
afterEach(async () => {
  expect(fake.violations).toEqual([]);
  place?.dispose();
  await fake.stop();
});

describe('the account of the Windows app', () => {
  it('signs in through the main process and shows who it is', async () => {
    const account = createWindowsAccount({ bridge: mainProcess() });
    const states: string[] = [];
    account.subscribe(() => states.push(account.getState().status));
    expect(await account.signIn()).toMatchObject({ status: 'signed-in', about: { email: EMAIL } });
    expect(states.filter((status, at) => status !== states[at - 1])).toEqual(['signed-out', 'signing-in', 'signed-in'].slice(states[0] === 'signed-out' ? 0 : 1));
    expect(opened).toHaveLength(1);
    expect(kept).toBeNull();
  });

  it('has no token on its side: what it sends carries none, and what it gets back neither', async () => {
    const bridge = mainProcess();
    const seen: string[] = [];
    const account = createWindowsAccount({
      bridge: { ...bridge, request: async (request) => { const answer = await bridge.request(request); seen.push(JSON.stringify([request.headers, 'offline' in answer ? null : answer.headers])); return answer; } },
    });
    await account.signIn();
    await account.send.list('backup');
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.join()).not.toMatch(/authorization|bearer|ya29|1\/\/0/i);
    expect(JSON.stringify(account)).not.toMatch(/ya29|1\/\/0/);
  });

  it('says so when the main process cannot keep a sign-in, and does not ask it to', async () => {
    const bridge = mainProcess({ canRemember: false });
    const signIn = vi.spyOn(bridge, 'signIn');
    const account = createWindowsAccount({ bridge });
    await vi.waitFor(() => expect(bridge.state).toBeDefined());
    await account.signIn({ remember: true });
    expect(account.remembers).toEqual({ available: false, on: false });
    expect(signIn).toHaveBeenCalledWith(false, 'cz');
  });

  it('hands out a new state when it learns whether a sign-in can be kept, so that the card is drawn again', async () => {
    const account = createWindowsAccount({ bridge: mainProcess() });
    const before = account.getState();
    const told = vi.fn();
    account.subscribe(told);
    await vi.waitFor(() => expect(account.remembers?.available).toBe(true));
    expect(told).toHaveBeenCalled();
    expect(account.getState()).not.toBe(before);
    expect(account.getState()).toEqual({ status: 'signed-out' });
  });

  it('is signed in at the next start when asked to stay, without a browser', async () => {
    const first = createWindowsAccount({ bridge: mainProcess() });
    await vi.waitFor(() => expect(first.remembers?.available).toBe(true));
    await first.signIn({ remember: true });
    expect(kept).toEqual(expect.any(String));
    opened = [];
    const next = createWindowsAccount({ bridge: mainProcess() });
    await signedIn(next);
    expect(next.remembers).toEqual({ available: true, on: true });
    expect(opened).toEqual([]);
  });

  it('checks a kept sign-in as soon as the connection is back', async () => {
    const first = createWindowsAccount({ bridge: mainProcess() });
    await vi.waitFor(() => expect(first.remembers?.available).toBe(true));
    await first.signIn({ remember: true });
    const listeners = new Map<string, () => void>();
    vi.stubGlobal('window', { addEventListener: (name: string, listener: () => void) => listeners.set(name, listener) });
    try {
      offline = true;
      const next = createWindowsAccount({ bridge: mainProcess() });
      await vi.waitFor(() => expect(next.remembers?.on).toBe(true));
      await vi.waitFor(() => expect(next.getState().status).toBe('signed-out'));
      expect(kept).toEqual(expect.any(String));
      offline = false;
      listeners.get('online')!();
      await signedIn(next);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('shows "signed out" as soon as Google no longer accepts the sign-in', async () => {
    const account = createWindowsAccount({ bridge: mainProcess() });
    await account.signIn();
    fake.removeGrant(EMAIL);
    await expect(account.send.list('backup')).rejects.toMatchObject({ kind: 'sign-in' });
    expect(account.getState()).toEqual({ status: 'signed-out' });
    // And asks nothing more of the main process until somebody signs in again.
    const before = fake.requests.length;
    await expect(account.send.about()).rejects.toMatchObject({ kind: 'sign-in' });
    expect(fake.requests).toHaveLength(before);
  });

  it('stays usable when the bridge itself fails', async () => {
    const gone = async () => { throw new Error('Error invoking remote method'); };
    const account = createWindowsAccount({ bridge: { state: gone, signIn: gone, cancelSignIn: gone, signOut: gone, disconnect: gone, request: gone, askForBackup: gone, takeBackupRequest: gone } });
    expect(await account.signIn()).toEqual({ status: 'failed', kind: 'refused', reason: 'main' });
    expect(account.getState()).toEqual({ status: 'signed-out' });
    account.cancelSignIn();
    await account.signOut();
    expect(await account.disconnect()).toBe(false);
    await expect(bridgeFetch({ request: gone })('https://www.googleapis.com/drive/v3/about')).rejects.toBeInstanceOf(TypeError);
  });
});

describe('a competition on its way between the web and Windows', () => {
  it('is backed up on the web, opened in Windows, changed there, and the web gets the new version', async () => {
    // The web: a page with a token of the web client.
    const web = BACKENDS.find(({ name }) => name === 'browser')!.create();
    await store(web.storage, competition(40_000));
    const webSend = driveHttp({ api: fake.url, token: () => fake.issueToken(EMAIL, 'web') });
    const first = backedUp(await backUp({ storage: web.storage, send: webSend, competitionId: ID, pause: async () => {} }));
    expect(first.file.props.from).toBe('web');
    web.dispose();

    // Windows: signed in through the main process, everything through its gate.
    place = BACKENDS.find(({ name }) => name === 'Windows')!.create();
    // The storage of the test has no bridge for files; these two calls of it are what a
    // backup reads photos with, and what tells the app that it runs in Windows.
    const { storage } = place;
    const photo = async (path: string, id: string) => new Uint8Array(await (await storage.getPhotoBlob({ path } as DirectoryHandle, id)).arrayBuffer());
    Object.assign(window.electronAPI!, {
      projectFile: {
        photoSize: async (path: string, id: string) => (await photo(path, id)).length,
        readPhotoPart: async (path: string, id: string, from: number, length: number) => (await photo(path, id)).slice(from, from + length),
      },
    });
    const account = createWindowsAccount({ bridge: mainProcess() });
    await account.signIn();
    const [entry] = await listBackups(account.send);
    expect(entry).toMatchObject({ fileId: first.record.fileId, name: NAME, from: 'web' });
    const file = await downloadBackup(account.send, entry!);
    expect((await checkProjectFile(file)).status).toBe('ok');

    // The competition as it is after opening and a change, backed up from Windows over the same file.
    await store(place.storage, competition(50_000));
    const second = backedUp(await backUp({ storage: place.storage, send: account.send, competitionId: ID, pause: async () => {} }));
    expect(second.file.props.from).toBe('windows');
    expect(fake.filesOf(EMAIL).filter(({ appProperties }) => appProperties.airq === 'backup')).toHaveLength(2);

    // Back on the web: both are listed, the one from Windows first, and it opens.
    const listed = await listBackups(webSend);
    expect(listed.map(({ from }) => from)).toEqual(['windows', 'web']);
    expect((await checkProjectFile(await downloadBackup(webSend, listed[0]!))).status).toBe('ok');
  });
});
