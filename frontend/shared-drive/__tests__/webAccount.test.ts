/**
 * Signing in on the web: what the page does with every answer of Google's library. The
 * library itself is played by a few lines here, with the documented names; the Drive
 * behind it is the stand-in server. The real window of Google is the business of the
 * browser tests.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createWebAccount, DRIVE_FILE_SCOPE, type AccountState, type DriveAccount } from '../src/index';
import { startFakeGoogle, type FakeGoogle } from '../testing/index';

const EMAIL = 'jana.novakova@example.com';
type Answer = Record<string, unknown> | { closed: true } | { blocked: true } | 'never';

let fake: FakeGoogle;
let account: DriveAccount;
/** What Google's window answers next. */
let answer: Answer;
/** What the page asked the library for. */
let asked: Array<Record<string, unknown>>;
let revoked: string[];
let clock: number;
let states: AccountState['status'][];

const token = (more: object = {}) => ({ access_token: fake.issueToken(EMAIL), expires_in: 3599, scope: DRIVE_FILE_SCOPE, token_type: 'Bearer', ...more });

beforeEach(async () => {
  fake = await startFakeGoogle({ account: EMAIL });
  asked = [];
  revoked = [];
  clock = 1_800_000_000_000;
  answer = token();
  (globalThis as { google?: unknown }).google = {
    accounts: {
      oauth2: {
        initTokenClient: (config: Record<string, unknown> & { callback: (r: object) => void; error_callback?: (e: object) => void }) => ({
          requestAccessToken() {
            asked.push(config);
            const now = answer;
            if (now === 'never') return;
            queueMicrotask(() => {
              if ('closed' in now) config.error_callback?.({ type: 'popup_closed' });
              else if ('blocked' in now) config.error_callback?.({ type: 'popup_failed_to_open' });
              else config.callback(now);
            });
          },
        }),
        hasGrantedAllScopes: (response: { scope?: string }, ...scopes: string[]) => scopes.every((scope) => String(response.scope).split(' ').includes(scope)),
        revoke(value: string, done: (r: object) => void) {
          revoked.push(value);
          void fetch(`${fake.url}/revoke`, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ token: value }) })
            .then((response) => done({ successful: response.ok }));
        },
      },
    },
  };
  account = createWebAccount({ clientId: fake.clients.web.id, load: async () => true, api: fake.url, now: () => clock });
  states = [];
  account.subscribe(() => states.push(account.getState().status));
});
afterEach(async () => {
  delete (globalThis as { google?: unknown }).google;
  expect(fake.violations).toEqual([]);
  await fake.stop();
});

describe('signing in on the web', () => {
  it('asks for the one permission, always with the choice of the account', async () => {
    const result = await account.signIn();
    expect(result).toMatchObject({ status: 'signed-in', about: { email: EMAIL, accountId: fake.accounts.get(EMAIL)!.permissionId } });
    expect(asked).toHaveLength(1);
    expect(asked[0]).toMatchObject({ client_id: fake.clients.web.id, scope: DRIVE_FILE_SCOPE, prompt: 'select_account' });
    expect(states).toEqual(['signing-in', 'signed-in']);
    expect(account.getState()).toMatchObject({ status: 'signed-in', about: { email: EMAIL } });
  });

  it('keeps the token in memory only', async () => {
    const stores = { local: new Map<string, string>(), session: new Map<string, string>() };
    const store = (kept: Map<string, string>) => ({ setItem: (key: string, value: string) => { kept.set(key, value); }, getItem: (key: string) => kept.get(key) ?? null, removeItem: (key: string) => { kept.delete(key); } });
    Object.assign(globalThis, { localStorage: store(stores.local), sessionStorage: store(stores.session) });
    let cookie = '';
    Object.assign(globalThis, { document: { get cookie() { return cookie; }, set cookie(value: string) { cookie = value; } } });
    try {
      const given = token();
      answer = given;
      await account.signIn();
      await account.send.about();
      expect([...stores.local, ...stores.session]).toEqual([]);
      expect(cookie).toBe('');
      // Nothing that can be turned into text holds it either.
      expect(JSON.stringify(account)).not.toContain(given.access_token);
      expect(JSON.stringify(account.getState())).not.toContain(given.access_token);
    } finally {
      for (const name of ['localStorage', 'sessionStorage', 'document']) delete (globalThis as Record<string, unknown>)[name];
    }
  });

  it.each([
    ['the user closes the window', { closed: true } as Answer, { status: 'cancelled' }],
    ['the browser does not open the window', { blocked: true } as Answer, { status: 'blocked' }],
    ['the user says no', { error: 'access_denied' } as Answer, { status: 'denied' }],
    ['Google reports another error', { error: 'server_error' } as Answer, { status: 'failed', kind: 'library', reason: 'server_error' }],
    ['the answer has no token', { expires_in: 3599, scope: DRIVE_FILE_SCOPE } as Answer, { status: 'failed', kind: 'library', reason: 'answer' }],
  ])('stays signed out when %s', async (_what, given, expected) => {
    answer = given;
    expect(await account.signIn()).toEqual(expected);
    expect(account.getState()).toEqual({ status: 'signed-out' });
    expect(states).toEqual(['signing-in', 'signed-out']);
  });

  it('does not put an error text of Google into its result', async () => {
    answer = { error: 'Something about jana.novakova@example.com <b>' };
    expect(await account.signIn()).toEqual({ status: 'failed', kind: 'library', reason: 'answer' });
  });

  it('counts a sign-in without the permission for Drive as refused', async () => {
    answer = token({ scope: 'openid email' });
    expect(await account.signIn()).toEqual({ status: 'denied' });
    expect(account.getState().status).toBe('signed-out');
    await expect(account.send.about()).rejects.toMatchObject({ kind: 'sign-in' });
  });

  it('says so when Google’s library did not load, and tries again at the next click', async () => {
    let loads = 0;
    account = createWebAccount({ clientId: fake.clients.web.id, load: async () => ++loads > 1, api: fake.url });
    expect(await account.signIn()).toEqual({ status: 'failed', kind: 'library', reason: 'not-loaded' });
    expect((await account.signIn()).status).toBe('signed-in');
  });

  it('says so when the Drive does not answer after Google said yes', async () => {
    fake.fault({ op: 'about', action: 'cut', times: 9 });
    expect(await account.signIn()).toMatchObject({ status: 'failed', kind: 'offline' });
    expect(account.getState().status).toBe('signed-out');
  });

  it('lets the user stop waiting for a window that never answers', async () => {
    answer = 'never';
    const waiting = account.signIn();
    await Promise.resolve();
    expect(account.getState().status).toBe('signing-in');
    // A second click while waiting starts no second window.
    expect(await account.signIn()).toEqual({ status: 'cancelled' });
    account.cancelSignIn();
    expect(await waiting).toEqual({ status: 'cancelled' });
    expect(account.getState().status).toBe('signed-out');
    expect(asked).toHaveLength(1);
  });

  it('lets the user go back while Google’s script is still loading, and while Drive is being asked', async () => {
    // Bug found 2027-01-02: "Cancel" did nothing until Google's window was open, so a
    // script that never loaded left the card waiting for good.
    account = createWebAccount({ clientId: fake.clients.web.id, load: () => new Promise(() => {}), api: fake.url });
    const loading = account.signIn();
    await Promise.resolve();
    expect(account.getState().status).toBe('signing-in');
    account.cancelSignIn();
    expect(await loading).toEqual({ status: 'cancelled' });
    expect(account.getState().status).toBe('signed-out');

    account = createWebAccount({ clientId: fake.clients.web.id, load: async () => true, api: fake.url });
    fake.delayMs = 5000;
    const asking = account.signIn();
    await vi.waitFor(() => expect(asked).toHaveLength(1));
    await new Promise((done) => setTimeout(done, 20));
    account.cancelSignIn();
    expect(await asking).toEqual({ status: 'cancelled' });
    fake.delayMs = 0;
    // The token that had arrived is not kept.
    expect(account.getState().status).toBe('signed-out');
    await expect(account.send.about()).rejects.toMatchObject({ kind: 'sign-in' });
  });

  it('is signed out by itself when the hour of the token is over', async () => {
    await account.signIn();
    clock += 3599 * 1000 - 61_000;
    await expect(account.send.about()).resolves.toMatchObject({ email: EMAIL });
    clock += 2000; // a minute before Google's own end
    await expect(account.send.about()).rejects.toMatchObject({ kind: 'sign-in' });
    expect(account.getState().status).toBe('signed-out');
    expect(fake.requests.filter((request) => request.op === 'about')).toHaveLength(2);
  });

  it('shows "signed out" as soon as Google refuses the token before its hour is over', async () => {
    await account.signIn();
    // The user removed the access in the settings of the Google account.
    fake.removeGrant(EMAIL);
    await expect(account.send.list('backup')).rejects.toMatchObject({ kind: 'sign-in' });
    expect(account.getState().status).toBe('signed-out');
    expect(states).toEqual(['signing-in', 'signed-in', 'signed-out']);
  });

  it('signing out forgets the token here and leaves the permission at Google', async () => {
    await account.signIn();
    await account.signOut();
    expect(account.getState().status).toBe('signed-out');
    await expect(account.send.about()).rejects.toMatchObject({ kind: 'sign-in' });
    expect(revoked).toEqual([]);
    expect(fake.requests.some((request) => request.op === 'revoke')).toBe(false);
  });

  it('disconnecting ends the permission at Google and signs out', async () => {
    const given = token();
    answer = given;
    await account.signIn();
    expect(await account.disconnect()).toBe(true);
    expect(revoked).toEqual([given.access_token]);
    expect(account.getState().status).toBe('signed-out');
    // The token is dead at Google as well, not only forgotten here.
    const direct = await fetch(`${fake.url}/drive/v3/about?fields=user`, { headers: { authorization: `Bearer ${given.access_token}` } });
    expect(direct.status).toBe(401);
  });

  it('is signed out here even when Google does not confirm the disconnection', async () => {
    await account.signIn();
    fake.fault({ op: 'revoke', action: { status: 503, reason: 'backendError' } });
    expect(await account.disconnect()).toBe(false);
    expect(account.getState().status).toBe('signed-out');
    expect(await account.disconnect()).toBe(false); // nobody signed in: nothing to end
  });
});
