/**
 * Signing in on the web, with Google's own library and its "token model": a window of
 * Google asks the user, and the page gets a token that works for about an hour.
 *
 * Documentation, read 2027-01-01: developers.google.com/identity/oauth2/web, the pages
 * `guides/use-token-model`, `reference/js-reference` and `guides/load-3p-authorization-library`.
 *
 *  - Google's script is loaded by the first click on a sign-in button and never before:
 *    who does not sign in never contacts Google.
 *  - The token is kept in the memory of this page only. It is gone with a reload; nothing
 *    about the account is stored in the browser.
 *  - There is no server of ours, so the token cannot be renewed without the user: after
 *    about an hour the next backup asks for one click again.
 */
import { DRIVE_FILE_SCOPE, GOOGLE } from './config';
import { driveHttp } from './driveHttp';
import { DriveError, type AccountState, type DriveAccount, type SignInResult } from './types';
import { watchSignIn } from './watchSignIn';

/** The part of Google's library that is used. */
interface TokenResponse { access_token?: string; expires_in?: number | string; scope?: string; error?: string }
interface GoogleOAuth2 {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    prompt?: string;
    callback: (response: TokenResponse) => void;
    error_callback?: (error: { type?: string }) => void;
  }): { requestAccessToken(override?: { prompt?: string }): void };
  hasGrantedAllScopes(response: TokenResponse, ...scopes: string[]): boolean;
  revoke(accessToken: string, done?: (response: { successful?: boolean }) => void): void;
}
const library = (): GoogleOAuth2 | undefined => (globalThis as { google?: { accounts?: { oauth2?: GoogleOAuth2 } } }).google?.accounts?.oauth2;

/** How long a token is trusted less than Google says, so that it never ends in the middle of a request. */
const EARLY_MS = 60_000;

let loading: Promise<boolean> | null = null;

/** Put Google's script on the page, once. Resolves false when it did not load; a later call tries again. */
export function loadGoogleLibrary(address: string = GOOGLE.library): Promise<boolean> {
  if (library()) return Promise.resolve(true);
  loading ??= new Promise<boolean>((resolve) => {
    const script = document.createElement('script');
    script.src = address;
    script.async = true;
    script.onload = () => resolve(library() !== undefined);
    script.onerror = () => {
      script.remove();
      resolve(false);
    };
    document.head.append(script);
  }).then((loaded) => {
    if (!loaded) loading = null;
    return loaded;
  });
  return loading;
}

export interface WebAccountOptions {
  clientId: string;
  /** Replaced in tests. */
  load?: () => Promise<boolean>;
  api?: string;
  now?: () => number;
}

export function createWebAccount({ clientId, load = loadGoogleLibrary, api, now = Date.now }: WebAccountOptions): DriveAccount {
  let state: AccountState = { status: 'signed-out' };
  let token: { value: string; until: number } | null = null;
  /** Ends the waiting for Google's window; set while one is open. */
  let giveUp: (() => void) | null = null;
  const listeners = new Set<() => void>();
  const show = (next: AccountState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const forget = () => {
    token = null;
    if (state.status !== 'signed-out') show({ status: 'signed-out' });
  };

  // Google may end the permission before the hour is over (the user removed the access):
  // the page then shows "signed out" instead of a button that can only fail.
  const send = watchSignIn(driveHttp({
    api,
    token: () => {
      if (token && now() >= token.until) forget(); // the hour is over
      return token?.value ?? null;
    },
  }), () => forget());

  /** Open Google's window and wait for its answer. */
  const askGoogle = (oauth2: GoogleOAuth2): Promise<TokenResponse | 'cancelled' | 'blocked'> =>
    new Promise((resolve) => {
      try {
        oauth2.initTokenClient({
          client_id: clientId,
          scope: DRIVE_FILE_SCOPE,
          // Always the choice of the account: a shared computer must not sign in the last person silently.
          prompt: 'select_account',
          callback: resolve,
          error_callback: ({ type }) => resolve(type === 'popup_failed_to_open' ? 'blocked' : 'cancelled'),
        }).requestAccessToken();
      } catch {
        resolve({ error: 'library' });
      }
    });

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    send,

    async signIn(): Promise<SignInResult> {
      if (state.status === 'signing-in') return { status: 'cancelled' };
      const before = state;
      show({ status: 'signing-in' });
      const end = (result: SignInResult): SignInResult => {
        giveUp = null;
        if (result.status === 'signed-in') show({ status: 'signed-in', about: result.about });
        else show(token ? before : { status: 'signed-out' });
        return result;
      };
      // The way back works in every part of the wait: while Google's script loads, while
      // its window is open, and while Drive is asked who signed in.
      const stopped = new Promise<'cancelled'>((resolve) => { giveUp = () => resolve('cancelled'); });
      try {
        const loaded = await Promise.race([load(), stopped]);
        if (loaded === 'cancelled') return end({ status: 'cancelled' });
        if (!loaded) return end({ status: 'failed', kind: 'library', reason: 'not-loaded' });
        const oauth2 = library();
        if (!oauth2) return end({ status: 'failed', kind: 'library', reason: 'missing' });
        const answer = await Promise.race([askGoogle(oauth2), stopped]);
        if (answer === 'cancelled' || answer === 'blocked') return end({ status: answer });
        if (answer.error === 'access_denied') return end({ status: 'denied' });
        const seconds = Number(answer.expires_in);
        if (answer.error || typeof answer.access_token !== 'string' || !answer.access_token || !Number.isFinite(seconds)) {
          return end({ status: 'failed', kind: 'library', reason: /^[a-z_]{1,40}$/.test(answer.error ?? '') ? answer.error! : 'answer' });
        }
        // The user may untick the permission on Google's screen; a token without it is of no use.
        if (!oauth2.hasGrantedAllScopes(answer, DRIVE_FILE_SCOPE)) return end({ status: 'denied' });
        token = { value: answer.access_token, until: now() + seconds * 1000 - EARLY_MS };
        const about = await Promise.race([send.about(), stopped]);
        if (about === 'cancelled') {
          token = null;
          return end({ status: 'cancelled' });
        }
        return end({ status: 'signed-in', about });
      } catch (error) {
        token = null;
        return end(error instanceof DriveError
          ? { status: 'failed', kind: error.kind, reason: error.reason }
          : { status: 'failed', kind: 'library', reason: 'unexpected' });
      }
    },

    cancelSignIn() {
      giveUp?.();
    },

    async signOut() {
      forget();
    },

    async disconnect() {
      const value = token?.value;
      const oauth2 = library();
      if (!value || !oauth2) {
        forget();
        return false;
      }
      const confirmed = await new Promise<boolean>((resolve) => {
        // Google's answer may never come; the token is forgotten here either way.
        const timer = setTimeout(() => resolve(false), 15_000);
        try {
          oauth2.revoke(value, (response) => {
            clearTimeout(timer);
            resolve(response?.successful === true);
          });
        } catch {
          clearTimeout(timer);
          resolve(false);
        }
      });
      forget();
      return confirmed;
    },
  };
}
