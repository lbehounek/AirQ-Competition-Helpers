// The backup to Google Drive in the real main.js (2027-01-01): what a page can ask
// for through the bridge, where the tokens are, and what is left on the disk.
// Google is a stand-in on 127.0.0.1, which only an unpackaged app accepts.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createWindowsAccount } from '../../shared-drive/src/index';
import { startMainProcess } from './support/mainProcess.js';
import { EMAIL, startGoogle } from './support/google.js';

const ENV = ['AIRQ_GOOGLE_STAND_IN', 'GOOGLE_DESKTOP_CLIENT_ID', 'GOOGLE_DESKTOP_CLIENT_SECRET'];

let google;
let userData;
let resourcesPath;
let kept;
const tokenFile = () => path.join(userData, 'google-sign-in.bin');
/** Everything below the folder of the app, as one text: to look for what must not be there. */
const onDisk = (dir = userData) => fs.readdirSync(dir, { withFileTypes: true })
  .map((entry) => (entry.isDirectory() ? onDisk(path.join(dir, entry.name)) : fs.readFileSync(path.join(dir, entry.name), 'latin1')))
  .join('\n');

/** Start the app as a developer runs it, pointed at the stand-in. */
const start = (options = {}) => startMainProcess({ userData, resourcesPath, isPackaged: false, browser: (address) => google.browser(address), ...options });
/** The account as the start page makes it, over the bridge of the real preload script. */
const accountOf = (running) => createWindowsAccount({ bridge: running.bridge().drive });
/**
 * Wait until a new page knows whether a sign-in was kept: first for the answer of the
 * main process (with it the account is already "signing in" when there is one to check),
 * then for the check at Google.
 */
const settled = async (account) => {
  await vi.waitFor(() => expect(account.remembers.available).toBe(true));
  await vi.waitFor(() => expect(account.getState().status).not.toBe('signing-in'));
};

beforeEach(async () => {
  google = await startGoogle();
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-drive-main-'));
  userData = path.join(tmp, 'user-data');
  resourcesPath = path.join(tmp, 'resources');
  fs.mkdirSync(path.join(userData, 'photo-sessions'), { recursive: true });
  fs.mkdirSync(resourcesPath);
  kept = Object.fromEntries(ENV.map((name) => [name, process.env[name]]));
  Object.assign(process.env, { AIRQ_GOOGLE_STAND_IN: google.fake.url, GOOGLE_DESKTOP_CLIENT_ID: google.client.clientId, GOOGLE_DESKTOP_CLIENT_SECRET: google.client.clientSecret });
  for (const level of ['error', 'warn', 'log']) vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(async () => {
  for (const name of ENV) {
    if (kept[name] === undefined) delete process.env[name];
    else process.env[name] = kept[name];
  }
  expect(google.fake.violations).toEqual([]);
  // Nothing about Google, an account or a token was ever written to the console.
  for (const level of ['error', 'warn', 'log']) {
    expect(JSON.stringify(console[level].mock.calls)).not.toMatch(/ya29|1\/\/0|GOCSPX|example\.com|upload_id|code=/);
  }
  vi.restoreAllMocks();
  await google.stop();
});

describe('a build without a Google client', () => {
  it('has no sign-in: nothing is opened, nothing is asked, nothing is kept', async () => {
    const running = await start({ isPackaged: true });
    const drive = running.bridge().drive;
    expect(await drive.state()).toEqual({ signedIn: false, remembered: false, canRemember: false });
    expect(await drive.signIn(true, 'cz')).toEqual({ status: 'failed', kind: 'refused' });
    expect(await drive.request({ method: 'GET', url: 'https://www.googleapis.com/drive/v3/about?fields=user', headers: {} })).toEqual({ offline: true });
    expect(await drive.disconnect()).toBe(false);
    await drive.signOut();
    expect(running.external).toEqual([]);
    expect(google.fake.requests).toEqual([]);
    expect(fs.existsSync(tokenFile())).toBe(false);
  });

  it('an installed app takes neither a client nor another Google from its environment', async () => {
    // The variables are set (see beforeEach); a packaged app must not look at them.
    const running = await start({ isPackaged: true });
    expect(await running.bridge().drive.signIn(false, 'cz')).toEqual({ status: 'failed', kind: 'refused' });
    expect(google.fake.requests).toEqual([]);
  });
});

describe('signing in from the app', () => {
  it('opens the system browser, ends signed in and comes back to the front', async () => {
    const running = await start();
    const account = accountOf(running);
    expect(account.getState()).toEqual({ status: 'signed-out' });
    const result = await account.signIn();
    expect(result).toMatchObject({ status: 'signed-in', about: { email: EMAIL } });
    expect(account.getState()).toMatchObject({ status: 'signed-in', about: { email: EMAIL } });
    expect(running.external).toHaveLength(1);
    expect(running.external[0].startsWith(`${google.fake.url}/o/oauth2/v2/auth?client_id=`)).toBe(true);
    expect(running.calls).toContain('focus');
    expect(google.visits[0].text).toContain('Hotovo, vraťte se do aplikace.');
    // The page can work with Drive now, and never held a token to do it.
    expect((await account.send.list('backup')).files).toEqual([]);
  });

  it('keeps nothing on the disk unless asked to, and is signed out after a restart', async () => {
    const running = await start();
    const account = accountOf(running);
    await account.signIn();
    expect(account.remembers).toEqual({ available: true, on: false });
    expect(fs.existsSync(tokenFile())).toBe(false);
    expect(onDisk()).not.toMatch(/1\/\/0fake|ya29/);

    const next = accountOf(await start());
    await settled(next);
    expect(next.getState()).toEqual({ status: 'signed-out' });
  });

  it('stays signed in over a restart when asked to, with the token encrypted in a file of its own', async () => {
    const account = accountOf(await start());
    await vi.waitFor(() => expect(account.remembers.available).toBe(true));
    await account.signIn({ remember: true });
    expect(account.remembers).toEqual({ available: true, on: true });
    expect(fs.existsSync(tokenFile())).toBe(true);
    const everything = onDisk();
    for (const secret of google.fake.secrets) expect(everything).not.toContain(secret);
    expect(everything).not.toContain(EMAIL);
    expect(fs.readFileSync(path.join(userData, 'config.json'), { encoding: 'utf8', flag: 'a+' })).not.toMatch(/google|token/i);

    const again = await start();
    const next = accountOf(again);
    await vi.waitFor(() => expect(next.getState().status).toBe('signed-in'));
    expect(next.getState().about.email).toBe(EMAIL);
    expect(next.remembers).toEqual({ available: true, on: true });
    // No browser was needed for it.
    expect(again.external).toEqual([]);
  });

  it('signing out removes the kept token; Google keeps the permission for the other computers', async () => {
    const account = accountOf(await start());
    await vi.waitFor(() => expect(account.remembers.available).toBe(true));
    await account.signIn({ remember: true });
    await account.signOut();
    expect(account.getState()).toEqual({ status: 'signed-out' });
    expect(fs.existsSync(tokenFile())).toBe(false);
    expect(google.fake.requests.some(({ op }) => op === 'revoke')).toBe(false);
    await expect(account.send.about()).rejects.toMatchObject({ kind: 'sign-in' });

    const next = accountOf(await start());
    await settled(next);
    expect(next.getState()).toEqual({ status: 'signed-out' });
  });

  it('disconnecting ends the permission at Google and removes the kept token', async () => {
    const account = accountOf(await start());
    await vi.waitFor(() => expect(account.remembers.available).toBe(true));
    await account.signIn({ remember: true });
    expect(await account.disconnect()).toBe(true);
    expect(google.fake.requests.filter(({ op }) => op === 'revoke').map(({ status }) => status)).toEqual([200]);
    expect(fs.existsSync(tokenFile())).toBe(false);
    expect(account.getState()).toEqual({ status: 'signed-out' });
  });

  it('does not offer to stay signed in where the system cannot keep a secret', async () => {
    const account = accountOf(await start({ canEncrypt: false }));
    await account.signIn({ remember: true });
    expect(account.remembers).toEqual({ available: false, on: false });
    expect(fs.existsSync(tokenFile())).toBe(false);
  });

  it('starts signed out, and removes the file, when the kept token cannot be read', async () => {
    fs.writeFileSync(tokenFile(), 'damaged');
    const next = accountOf(await start());
    await settled(next);
    expect(next.getState()).toEqual({ status: 'signed-out' });
    expect(fs.existsSync(tokenFile())).toBe(false);
  });

  it('asks to sign in again when Google has ended the kept permission meanwhile', async () => {
    const account = accountOf(await start());
    await vi.waitFor(() => expect(account.remembers.available).toBe(true));
    await account.signIn({ remember: true });
    google.fake.removeGrant(EMAIL);
    const next = accountOf(await start());
    await settled(next);
    expect(next.getState()).toEqual({ status: 'signed-out' });
    expect(fs.existsSync(tokenFile())).toBe(false);
  });

  it('keeps the sign-in when the app starts without a connection', async () => {
    const account = accountOf(await start());
    await vi.waitFor(() => expect(account.remembers.available).toBe(true));
    await account.signIn({ remember: true });
    google.fake.fault({ op: 'token', action: 'cut', times: 1 });
    const offline = accountOf(await start());
    await settled(offline);
    expect(offline.getState()).toEqual({ status: 'signed-out' });
    expect(fs.existsSync(tokenFile())).toBe(true);
    // With the connection back, the next start is signed in without a browser.
    const online = accountOf(await start());
    await vi.waitFor(() => expect(online.getState().status).toBe('signed-in'));
  });

  // Found in review 2027-01-02: after a reload no sign-in could start for five minutes.
  it('ends the wait for the browser when the page that waited is reloaded', async () => {
    let opened;
    const running = await start({ browser: (address) => { opened = address; } });
    const waiting = accountOf(running).signIn();
    await vi.waitFor(() => expect(opened).toBeDefined());
    // The reload, as Electron reports it for the main window.
    running.windows[0].reload();
    expect(await waiting).toEqual({ status: 'cancelled' });
    // The new page can sign in at once.
    const again = running.bridge().drive.signIn(false, 'cz');
    await vi.waitFor(() => expect(running.external.length).toBeGreaterThan(1));
    await running.bridge().drive.cancelSignIn();
    expect(await again).toEqual({ status: 'cancelled' });
  });

  it.each(['deny', 'without-drive'])('stays signed out when the user answers "%s"', async (mode) => {
    google.fake.consent.mode = mode;
    const account = accountOf(await start());
    expect(await account.signIn({ remember: true })).toEqual({ status: 'denied' });
    expect(account.getState()).toEqual({ status: 'signed-out' });
    expect(fs.existsSync(tokenFile())).toBe(false);
  });

  it('lets the user stop waiting for the browser, and opens only one browser at a time', async () => {
    let opened;
    const running = await start({ browser: (address) => { opened = address; } });
    const account = accountOf(running);
    const waiting = account.signIn();
    await vi.waitFor(() => expect(opened).toBeDefined());
    expect(account.getState()).toEqual({ status: 'signing-in' });
    // A second click, or a second page, while the browser is open.
    expect(await account.signIn()).toEqual({ status: 'cancelled' });
    expect(await running.bridge().drive.signIn(false, 'cz')).toEqual({ status: 'cancelled' });
    expect(running.external).toHaveLength(1);
    account.cancelSignIn();
    expect(await waiting).toEqual({ status: 'cancelled' });
    expect(account.getState()).toEqual({ status: 'signed-out' });
    // The answer that comes after it finds nobody listening.
    expect((await google.browser(opened)).text).toMatch(/^no answer/);
    expect(account.getState()).toEqual({ status: 'signed-out' });
  });

  it('shows the page of the browser in the language of the app', async () => {
    const running = await start();
    const account = createWindowsAccount({ bridge: running.bridge().drive, locale: () => 'en' });
    await account.signIn();
    expect(google.visits[0].text).toContain('Done, go back to the app.');
  });
});

describe('what a page can do', () => {
  it('cannot get a request past the list, signed in or not', async () => {
    const running = await start();
    const drive = running.bridge().drive;
    await accountOf(running).signIn();
    const before = google.fake.requests.length;
    const answer = await drive.request({ method: 'POST', url: 'https://www.googleapis.com/drive/v3/files/1AbCdEfGhIjKlMnOp/permissions', headers: { 'content-type': 'application/json; charset=UTF-8' }, body: '{"role":"reader","type":"anyone"}' });
    expect(answer.status).toBe(403);
    expect(google.fake.requests).toHaveLength(before);
  });

  it('refuses a caller that is not a page of the app', async () => {
    const running = await start();
    const stranger = { senderFrame: { url: 'https://example.com/' }, sender: { id: 1 } };
    for (const channel of running.channels().filter((name) => name.startsWith('drive-'))) {
      await expect(running.handler(channel)(stranger)).rejects.toThrow(`${channel}: untrusted sender`);
    }
    expect(running.channels().filter((name) => name.startsWith('drive-')).sort()).toEqual([
      'drive-ask-backup', 'drive-cancel-sign-in', 'drive-disconnect', 'drive-request', 'drive-sign-in', 'drive-sign-out', 'drive-state', 'drive-take-backup-request',
    ]);
  });

  it('carries the wish for a backup from the map to the start page, once and not for long', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const drive = (await start()).bridge().drive;
      expect(await drive.takeBackupRequest()).toBe(false);
      await drive.askForBackup();
      expect(await drive.takeBackupRequest()).toBe(true);
      expect(await drive.takeBackupRequest()).toBe(false);
      await drive.askForBackup();
      vi.setSystemTime(Date.now() + 2 * 60_000);
      expect(await drive.takeBackupRequest()).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });
});
