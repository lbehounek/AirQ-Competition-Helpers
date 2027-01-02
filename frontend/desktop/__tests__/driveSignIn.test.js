// Signing in to Google from the Windows app (2027-01-01): the answer of the browser
// on 127.0.0.1, the tokens in the main process, and the file that keeps a sign-in.
// Against a stand-in for Google that checks what the documentation asks for.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startGoogle } from './support/google.js';

const require = createRequire(import.meta.url);
const { GOOGLE, DRIVE_FILE_SCOPE, asDriveClient, readDriveClient, standInEndpoints, GENERATED_FILE } = require('../lib/driveClient.js');
const { signInWithGoogle, listenForAnswer, authAddress, newAttempt, answerPage, readTokens } = require('../lib/driveOAuth.js');
const { createDriveVault } = require('../lib/driveVault.js');
const { createDriveTokens } = require('../lib/driveTokens.js');

let google;
let dir;
beforeEach(async () => {
  google = await startGoogle();
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-drive-'));
});
afterEach(async () => {
  expect(google.fake.violations).toEqual([]);
  await google.stop();
  vi.useRealTimers();
});

const signIn = (more = {}) => signInWithGoogle({ client: google.client, endpoints: google.endpoints, fetch, openBrowser: (address) => google.browser(address), ...more });
/** Whether anything still listens on the port of `address`. */
const isOpen = (address) => new Promise((resolve) => {
  const socket = net.connect(Number(new URL(address).port), '127.0.0.1');
  socket.once('connect', () => { socket.destroy(); resolve(true); });
  socket.once('error', () => resolve(false));
});

describe('the Google client of a build', () => {
  const id = '1234567890-abc123.apps.googleusercontent.com';

  it('is read from the file the build wrote, and is nothing without it', () => {
    expect(readDriveClient(dir)).toBeNull();
    fs.writeFileSync(path.join(dir, GENERATED_FILE), JSON.stringify({ clientId: id, clientSecret: 'GOCSPX-made-up-for-tests' }));
    expect(readDriveClient(dir)).toEqual({ clientId: id, clientSecret: 'GOCSPX-made-up-for-tests' });
    fs.writeFileSync(path.join(dir, GENERATED_FILE), '{ not json');
    expect(readDriveClient(dir)).toBeNull();
  });

  it('is not in the repository', () => {
    expect(fs.existsSync(path.join(import.meta.dirname, '../lib', GENERATED_FILE))).toBe(false);
    expect(readDriveClient()).toBeNull();
  });

  it.each([
    [{ clientId: id }], [{ clientSecret: 'GOCSPX-made-up-for-tests' }], [{ clientId: 'x', clientSecret: 'GOCSPX-made-up-for-tests' }],
    [{ clientId: id, clientSecret: 'short' }], [{ clientId: id, clientSecret: 'with space in it' }], [{ clientId: id, clientSecret: 'line\nbreak-in-it' }],
    [null], ['text'], [[]],
  ])('refuses %j', (value) => {
    expect(asDriveClient(value)).toBeNull();
  });

  it('talks to Google, and to a stand-in only in an unpackaged app and only on 127.0.0.1', () => {
    expect(GOOGLE).toEqual({
      auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token',
      revoke: 'https://oauth2.googleapis.com/revoke', api: 'https://www.googleapis.com',
    });
    expect(standInEndpoints('http://127.0.0.1:4567', false).api).toBe('http://127.0.0.1:4567');
    expect(standInEndpoints('http://127.0.0.1:4567', true)).toBeNull();
    for (const other of [undefined, '', 'https://127.0.0.1:4567', 'http://localhost:4567', 'http://127.0.0.1.example.com:4567', 'http://127.0.0.1:4567/x', 'http://192.168.1.5:4567', 'http://127.0.0.1:4567@example.com']) {
      expect(standInEndpoints(other, false)).toBeNull();
    }
  });
});

describe('the sign-in in the system browser', () => {
  it('asks for the one permission with PKCE and a state, and ends signed in', async () => {
    const result = await signIn();
    expect(result.status).toBe('signed-in');
    expect(result.tokens).toEqual({ access: expect.any(String), seconds: 3599, refresh: expect.stringMatching(/^1\/\//) });
    const asked = new URL(google.visits[0].address).searchParams;
    expect(Object.fromEntries(asked)).toEqual({
      client_id: google.client.clientId, redirect_uri: expect.stringMatching(/^http:\/\/127\.0\.0\.1:\d+$/), response_type: 'code', scope: DRIVE_FILE_SCOPE,
      code_challenge: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), code_challenge_method: 'S256', state: expect.stringMatching(/^[A-Za-z0-9_-]{32}$/), prompt: 'select_account',
    });
    // The secret of the client and of PKCE go to the token address only, never into the browser.
    expect(google.visits[0].address).not.toContain(google.client.clientSecret);
  });

  it('shows the browser a page that says to go back, runs nothing and keeps nothing', async () => {
    await signIn();
    const [{ text, status, headers }] = google.visits;
    expect(status).toBe(200);
    expect(text).toContain('Hotovo, vraťte se do aplikace.');
    expect(text).not.toMatch(/<script|http/i);
    expect(headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(headers.get('cache-control')).toBe('no-store');
    expect(headers.get('referrer-policy')).toBe('no-referrer');
    await signIn({ locale: 'en' });
    expect(google.visits[1].text).toContain('Done, go back to the app.');
    expect(answerPage('xx', 'done')).toContain('Hotovo');
  });

  it('listens on 127.0.0.1 only, for one answer, and is closed afterwards', async () => {
    let redirect;
    await signIn({ openBrowser: async (address) => {
      redirect = new URL(address).searchParams.get('redirect_uri');
      expect(await isOpen(redirect)).toBe(true);
      await google.browser(address);
    } });
    expect(new URL(redirect).hostname).toBe('127.0.0.1');
    expect(await isOpen(redirect)).toBe(false);
    // The same answer a second time finds nobody.
    const again = await fetch(google.visits[0].back).then(() => 'answered', () => 'nobody there');
    expect(again).toBe('nobody there');
  });

  it('picks a new port and new secrets every time', async () => {
    await signIn();
    await signIn();
    const [first, second] = google.visits.map(({ address }) => new URL(address).searchParams);
    expect(first.get('state')).not.toBe(second.get('state'));
    expect(first.get('code_challenge')).not.toBe(second.get('code_challenge'));
    expect(newAttempt().verifier).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('ignores an answer with another state, and goes on waiting for the right one', async () => {
    const result = await signIn({ openBrowser: async (address) => {
      const forged = await google.browser(address, (back) => back.replace(/state=[^&]+/, 'state=somebody-elses-state-0123456789'));
      expect(forged.status).toBe(400);
      expect(forged.text).toContain('Tato adresa k ničemu neslouží.');
      const missing = await google.browser(address, (back) => back.replace(/&?state=[^&]+/, ''));
      expect(missing.status).toBe(400);
      await google.browser(address);
    } });
    expect(result.status).toBe('signed-in');
  });

  it('answers only a browser that was sent to 127.0.0.1 by number, and only with GET on its one address', async () => {
    const listening = await listenForAnswer({ state: 'the-state-of-this-attempt-0123456789', locale: 'cz' });
    const port = new URL(listening.redirectUri).port;
    const ask = (pathAndQuery, init = {}) => fetch(`http://127.0.0.1:${port}${pathAndQuery}`, init).then((response) => response.status);
    const right = '?code=4/0Aabc&state=the-state-of-this-attempt-0123456789';
    expect(await ask(`/other${right}`)).toBe(400);
    expect(await ask(`/${right}`, { method: 'POST' })).toBe(400);
    // Another page reaching it through a name of its own (DNS rebinding) is turned away.
    const viaName = await new Promise((resolve) => {
      const socket = net.connect(Number(port), '127.0.0.1', () => socket.write(`GET /${right} HTTP/1.1\r\nHost: attacker.example:${port}\r\nConnection: close\r\n\r\n`));
      let answer = '';
      socket.on('data', (chunk) => { answer += chunk; });
      socket.on('close', () => resolve(answer));
    });
    expect(viaName).toMatch(/^HTTP\/1\.1 400/);
    // An address that is none (found in review 2027-01-02: it threw in the main process).
    const noAddress = await new Promise((resolve) => {
      const socket = net.connect(Number(port), '127.0.0.1', () => socket.write(`GET // HTTP/1.1\r\nHost: 127.0.0.1:${port}\r\nConnection: close\r\n\r\n`));
      let answer = '';
      socket.on('data', (chunk) => { answer += chunk; });
      socket.on('close', () => resolve(answer));
    });
    expect(noAddress).toMatch(/^HTTP\/1\.1 400/);
    expect(await ask(`/${right}`)).toBe(200);
    expect(await listening.answer).toEqual({ code: '4/0Aabc' });
  });

  it.each(['deny', 'without-drive'])('is refused when the user answers "%s"', async (mode) => {
    google.fake.consent.mode = mode;
    expect(await signIn()).toEqual({ status: 'denied' });
    if (mode === 'deny') expect(google.visits[0].text).toContain('Přihlášení jste nepovolili.');
  });

  it('stops waiting when the user goes back, and closes the port at once', async () => {
    const stop = new AbortController();
    let redirect;
    const waiting = signIn({ signal: stop.signal, openBrowser: async (address) => { redirect = new URL(address).searchParams.get('redirect_uri'); } });
    await vi.waitFor(() => expect(redirect).toBeDefined());
    expect(await isOpen(redirect)).toBe(true);
    stop.abort();
    expect(await waiting).toEqual({ status: 'cancelled' });
    expect(await isOpen(redirect)).toBe(false);
  });

  it('gives up after its time limit, and closes the port', async () => {
    let redirect;
    const result = await signIn({ timeoutMs: 30, openBrowser: async (address) => { redirect = new URL(address).searchParams.get('redirect_uri'); } });
    expect(result).toEqual({ status: 'cancelled' });
    expect(await isOpen(redirect)).toBe(false);
  });

  it('closes the port when no browser could be opened', async () => {
    let redirect;
    const result = await signIn({ openBrowser: async (address) => { redirect = new URL(address).searchParams.get('redirect_uri'); throw new Error('no browser'); } });
    expect(result).toEqual({ status: 'failed', kind: 'refused' });
    expect(await isOpen(redirect)).toBe(false);
  });

  it('says why when Google’s token address does not play along', async () => {
    const answers = (response) => signIn({ fetch: async () => response() });
    expect(await answers(() => { throw new TypeError('fetch failed'); })).toEqual({ status: 'failed', kind: 'offline' });
    expect(await answers(() => new Response('{"error":"invalid_grant"}', { status: 400 }))).toEqual({ status: 'failed', kind: 'refused' });
    expect(await answers(() => new Response('oops', { status: 503 }))).toEqual({ status: 'failed', kind: 'offline' });
    expect(await answers(() => new Response('<html>', { status: 200 }))).toEqual({ status: 'failed', kind: 'bad-answer' });
    expect(await answers(() => Response.json({ access_token: 'x'.repeat(20), expires_in: 'soon', scope: DRIVE_FILE_SCOPE }))).toEqual({ status: 'failed', kind: 'bad-answer' });
  });

  it('a code alone is worthless: the exchange needs the secret of this attempt', async () => {
    let code;
    await signIn({ openBrowser: async (address) => { code = new URL((await google.browser(address)).back).searchParams.get('code'); } });
    const stolen = await fetch(google.endpoints.token, {
      method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ client_id: google.client.clientId, client_secret: google.client.clientSecret, code, code_verifier: newAttempt().verifier, grant_type: 'authorization_code', redirect_uri: 'http://127.0.0.1:1' }),
    });
    expect(stolen.status).toBe(400);
  });

  it('builds the address from Google’s own and nothing of the user', () => {
    const address = authAddress(GOOGLE, google.client, newAttempt(), 'http://127.0.0.1:5000');
    expect(address.startsWith('https://accounts.google.com/o/oauth2/v2/auth?client_id=')).toBe(true);
    expect(address).not.toMatch(/login_hint|email|access_type/);
  });

  it('takes of an answer only what has the right shape', () => {
    expect(readTokens({ access_token: 'a'.repeat(30), expires_in: 3599, scope: 'a b' })).toEqual({ access: 'a'.repeat(30), seconds: 3599, refresh: null, scopes: ['a', 'b'] });
    for (const bad of [null, 'x', {}, { access_token: 'short', expires_in: 1 }, { access_token: 'a'.repeat(30), expires_in: -1 }, { access_token: 'a'.repeat(30), expires_in: 10, refresh_token: 7 }, { access_token: 'a'.repeat(5000), expires_in: 10 }]) {
      expect(readTokens(bad)).toBeNull();
    }
  });
});

describe('the file that keeps a sign-in', () => {
  const file = () => path.join(dir, 'google-sign-in.bin');
  /** The encryption of the system, as far as the app uses it. */
  const safeStorage = (more = {}) => ({
    isAsyncEncryptionAvailable: async () => true,
    encryptStringAsync: async (text) => Buffer.from(`locked:${Buffer.from(text).toString('hex')}`),
    decryptStringAsync: async (bytes) => {
      const [, hex] = /^locked:([0-9a-f]+)$/.exec(bytes.toString()) ?? [];
      if (!hex) throw new Error('cannot decrypt');
      return { result: Buffer.from(hex, 'hex').toString(), shouldReEncrypt: false };
    },
    ...more,
  });
  const vault = (more) => createDriveVault({ getPath: file, safeStorage: safeStorage(more) });
  const TOKEN = '1//0fake-long-term-token-of-a-test';

  it('holds the token encrypted, gives it back, and is gone after clearing', async () => {
    expect(await vault().load()).toBeNull();
    expect(await vault().save(TOKEN)).toBe(true);
    expect(fs.readFileSync(file(), 'utf8')).not.toContain(TOKEN);
    expect(await vault().load()).toBe(TOKEN);
    expect(vault().clear()).toBe(true);
    expect(fs.existsSync(file())).toBe(false);
    expect(vault().clear()).toBe(true);
  });

  it('keeps nothing where the system cannot encrypt, and removes what was there', async () => {
    await vault().save(TOKEN);
    const plain = vault({ isAsyncEncryptionAvailable: async () => false });
    expect(await plain.available()).toBe(false);
    expect(await plain.save(TOKEN)).toBe(false);
    expect(fs.existsSync(file())).toBe(false);
    expect(await vault({ isAsyncEncryptionAvailable: async () => { throw new Error('no keyring'); } }).available()).toBe(false);
  });

  it('removes a file it cannot read: damaged, of another user, or not a token', async () => {
    for (const content of ['garbage', `locked:${Buffer.from('short').toString('hex')}`, Buffer.alloc(20_000, 1)]) {
      fs.writeFileSync(file(), content);
      expect(await vault().load()).toBeNull();
      expect(fs.existsSync(file())).toBe(false);
    }
    await vault().save(TOKEN);
    expect(await vault({ encryptStringAsync: async () => { throw new Error('locked out'); } }).save(TOKEN)).toBe(false);
    expect(fs.existsSync(file())).toBe(false);
  });

  it('writes the file again when the system has a newer key', async () => {
    await vault().save(TOKEN);
    const encrypt = vi.fn(safeStorage().encryptStringAsync);
    const rotated = vault({ encryptStringAsync: encrypt, decryptStringAsync: async (bytes) => ({ ...(await safeStorage().decryptStringAsync(bytes)), shouldReEncrypt: true }) });
    expect(await rotated.load()).toBe(TOKEN);
    expect(encrypt).toHaveBeenCalledWith(TOKEN);
  });
});

describe('the tokens in the main process', () => {
  let clock;
  let kept;
  const vault = () => ({
    available: async () => true,
    save: vi.fn(async (token) => { kept = token; return true; }),
    load: async () => kept,
    clear: vi.fn(() => { kept = null; return true; }),
  });
  const tokens = (more = {}) => createDriveTokens({ client: google.client, endpoints: google.endpoints, fetch, vault: vault(), now: () => clock, ...more });
  const signedIn = async (remember, more) => {
    const keeper = tokens(more);
    const result = await signIn();
    await keeper.adopt(result.tokens, remember);
    return { keeper, ...result.tokens };
  };
  beforeEach(() => {
    clock = 1_800_000_000_000;
    kept = null;
  });

  it('keep the long-term token on the disk only when asked to', async () => {
    const without = await signedIn(false);
    expect(kept).toBeNull();
    expect(without.keeper.isSignedIn()).toBe(true);
    expect(without.keeper.isRemembered()).toBe(false);
    const withIt = await signedIn(true);
    expect(kept).toBe(withIt.refresh);
    expect(withIt.keeper.isRemembered()).toBe(true);
    // Signing in again without the tick removes what was kept.
    await signedIn(false);
    expect(kept).toBeNull();
  });

  it('give the short token while it is good and get a new one a minute before its end', async () => {
    const { keeper, access } = await signedIn(false);
    expect(await keeper.accessToken()).toEqual({ token: access });
    clock += (3599 - 61) * 1000;
    expect(await keeper.accessToken()).toEqual({ token: access });
    clock += 2000;
    const renewed = await keeper.accessToken();
    expect(renewed.token).not.toBe(access);
    expect(google.fake.requests.filter(({ op }) => op === 'token')).toHaveLength(2);
  });

  it('ask Google once when several requests need a new token at the same time', async () => {
    const { keeper } = await signedIn(false);
    clock += 3600 * 1000;
    const [a, b, c] = await Promise.all([keeper.accessToken(), keeper.accessToken(), keeper.accessToken()]);
    expect(a.token).toBe(b.token);
    expect(b.token).toBe(c.token);
    expect(google.fake.requests.filter(({ op }) => op === 'token')).toHaveLength(2);
  });

  it('start again from the kept token after the app was closed', async () => {
    const { refresh } = await signedIn(true);
    const next = tokens();
    expect(next.isSignedIn()).toBe(false);
    expect(await next.restore()).toBe(true);
    expect(next.isSignedIn()).toBe(true);
    expect((await next.accessToken()).token).toEqual(expect.any(String));
    expect(kept).toBe(refresh);
  });

  it('forget everything, the file too, when Google no longer accepts the long-term token', async () => {
    const { keeper } = await signedIn(true);
    google.fake.revokeAll?.();
    await fetch(google.endpoints.revoke, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: kept }) });
    clock += 3600 * 1000;
    expect(await keeper.accessToken()).toEqual({ signedOut: true });
    expect(kept).toBeNull();
    expect(keeper.isSignedIn()).toBe(false);
  });

  // Found in review 2027-01-02: any answer that could not be read removed the kept sign-in.
  it.each([
    ['an answer cut in the middle', () => new Response('{"access_tok', { status: 200 })],
    ['a refusal that is not "invalid_grant"', () => Response.json({ error: 'invalid_client' }, { status: 401 })],
    ['a page of a proxy', () => new Response('<html>Sign in to the network</html>', { status: 403 })],
  ])('keep the sign-in on %s', async (_what, answer) => {
    let broken = false;
    const { keeper, refresh } = await signedIn(true, { fetch: (...args) => (broken ? Promise.resolve(answer()) : fetch(...args)) });
    clock += 3600 * 1000;
    broken = true;
    expect(await keeper.accessToken()).toEqual({ offline: true });
    expect(kept).toBe(refresh);
    broken = false;
    expect((await keeper.accessToken()).token).toEqual(expect.any(String));
  });

  // Found in review 2027-01-02: a renewal in flight brought a signed-out user back.
  it('stay signed out when a renewal answers after the sign-out', async () => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    let hold = false;
    const { keeper } = await signedIn(true, { fetch: async (...args) => { if (hold) await held; return fetch(...args); } });
    clock += 3600 * 1000;
    hold = true;
    const renewal = keeper.accessToken();
    keeper.forget();
    release();
    expect(await renewal).toEqual({ signedOut: true });
    expect(keeper.isSignedIn()).toBe(false);
    expect(await keeper.accessToken()).toEqual({ signedOut: true });
    expect(kept).toBeNull();
  });

  it('a late failed renewal of the previous user does not end the sign-in of the next one', async () => {
    let release;
    const held = new Promise((resolve) => { release = resolve; });
    let hold = false;
    const { keeper } = await signedIn(true, { fetch: async (...args) => { if (hold) { await held; return Response.json({ error: 'invalid_grant' }, { status: 400 }); } return fetch(...args); } });
    clock += 3600 * 1000;
    hold = true;
    const renewal = keeper.accessToken();
    hold = false;
    const next = await signIn();
    await keeper.adopt(next.tokens, true);
    release();
    expect(await renewal).toEqual({ signedOut: true });
    expect(keeper.isSignedIn()).toBe(true);
    expect(kept).toBe(next.tokens.refresh);
    expect(await keeper.accessToken()).toEqual({ token: next.tokens.access });
  });

  it('leave nothing on the disk when the user signs out while the token is being written', async () => {
    let release;
    const written = new Promise((resolve) => { release = resolve; });
    const slow = { available: async () => true, load: async () => kept, clear: () => { kept = null; return true; }, save: async (token) => { await written; kept = token; return true; } };
    const keeper = tokens({ vault: slow });
    const result = await signIn();
    const adopting = keeper.adopt(result.tokens, true);
    keeper.forget();
    release();
    await adopting;
    expect(kept).toBeNull();
    expect(keeper.isSignedIn()).toBe(false);
    expect(keeper.isRemembered()).toBe(false);
  });

  it('keep the sign-in when Google merely cannot be reached', async () => {
    let online = true;
    const { keeper, refresh } = await signedIn(true, { fetch: (...args) => (online ? fetch(...args) : Promise.reject(new TypeError('fetch failed'))) });
    clock += 3600 * 1000;
    online = false;
    expect(await keeper.accessToken()).toEqual({ offline: true });
    expect(kept).toBe(refresh);
    online = true;
    expect((await keeper.accessToken()).token).toEqual(expect.any(String));
  });

  it('are signed out after the hour when there is no long-term token', async () => {
    const keeper = tokens();
    await keeper.adopt({ access: 'a'.repeat(40), seconds: 3599, refresh: null }, true);
    expect(keeper.isRemembered()).toBe(false);
    clock += 3600 * 1000;
    expect(await keeper.accessToken()).toEqual({ signedOut: true });
  });

  it('end the permission at Google with the token in the body, and forget it here either way', async () => {
    const { keeper, access } = await signedIn(true);
    expect(await keeper.revoke()).toBe(true);
    expect(kept).toBeNull();
    expect(await keeper.accessToken()).toEqual({ signedOut: true });
    const after = await fetch(`${google.endpoints.api}/drive/v3/about?fields=user`, { headers: { authorization: `Bearer ${access}` } });
    expect(after.status).toBe(401);
    expect(await keeper.revoke()).toBe(false); // nothing left to end

    const offline = await signedIn(true, { fetch: (address, init) => (String(address).endsWith('/revoke') ? Promise.reject(new TypeError('fetch failed')) : fetch(address, init)) });
    expect(await offline.keeper.revoke()).toBe(false);
    expect(kept).toBeNull();
    expect(offline.keeper.isSignedIn()).toBe(false);
  });
});
