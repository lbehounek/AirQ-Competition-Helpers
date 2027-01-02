/**
 * Signing in from the Windows app. Everything that touches Google happens in the main
 * process of the app (desktop/lib/drive*.js): the browser is opened there, the tokens
 * stay there, and every request to Drive passes its closed list. This page gets no
 * token at all; it only asks, through the bridge.
 *
 * The requests themselves are made by the same code as on the web (`driveHttp`), with
 * the bridge in the place of `fetch`. So the web and Windows cannot ask differently.
 */
import type { DriveBridge, DriveGateRequest } from '@airq/shared-platform';
import { driveHttp } from './driveHttp';
import { DriveError, type AccountState, type DriveAccount, type SignInResult } from './types';
import { watchSignIn } from './watchSignIn';

/**
 * What `driveHttp` gets instead of a token. The main process drops it and puts the real
 * one in; it only has to be there for "signed in" to be true on this side.
 */
const IN_MAIN_PROCESS = 'kept-in-the-main-process';

/** Statuses that must not carry a body when a `Response` is made. */
const NO_BODY = new Set([204, 205, 304]);

/** `fetch`, as far as `driveHttp` uses it, over the bridge. */
export function bridgeFetch(bridge: Pick<DriveBridge, 'request'>): typeof fetch {
  return async (input, init = {}) => {
    const headers = Object.fromEntries(
      Object.entries((init.headers ?? {}) as Record<string, string>)
        .map(([key, value]) => [key.toLowerCase(), value] as const)
        // The placeholder never leaves the page: the main process adds the real token.
        .filter(([key]) => key !== 'authorization'),
    );
    const body = init.body;
    const request: DriveGateRequest = {
      method: init.method ?? 'GET',
      url: String(input),
      headers,
      ...(typeof body === 'string' || body instanceof Uint8Array ? { body } : {}),
    };
    const answer = await bridge.request(request).catch(() => ({ offline: true as const }));
    // What `fetch` does without a connection; `driveHttp` turns it into "offline".
    if ('offline' in answer) throw new TypeError('offline');
    const bytes = new Uint8Array(answer.body);
    return new Response(NO_BODY.has(answer.status) || bytes.length === 0 ? null : bytes, { status: answer.status, headers: answer.headers });
  };
}

export interface WindowsAccountOptions {
  bridge: DriveBridge;
  /** Language of the page the browser ends on. */
  locale?: () => string;
}

export function createWindowsAccount({ bridge, locale = () => 'cz' }: WindowsAccountOptions): DriveAccount {
  let state: AccountState = { status: 'signed-out' };
  let remembers = { available: false, on: false };
  /** Whether the main process has a sign-in; only then a request is worth sending. */
  let hasSignIn = false;
  const listeners = new Set<() => void>();
  const show = (next: AccountState) => {
    state = next;
    for (const listener of listeners) listener();
  };
  const forget = () => {
    hasSignIn = false;
    if (state.status === 'signed-in') show({ status: 'signed-out' });
  };
  /**
   * What is known about staying signed in. The state is handed out as a new object with
   * it, so that a screen that watches the state is drawn again.
   */
  const know = (next: { available: boolean; on: boolean }) => {
    remembers = next;
    show({ ...state });
  };

  const send = watchSignIn(driveHttp({ token: () => (hasSignIn ? IN_MAIN_PROCESS : null), fetch: bridgeFetch(bridge) }), forget);

  /** Ask Drive who is signed in; that is also the proof that the sign-in still works. */
  async function showWho(): Promise<SignInResult> {
    hasSignIn = true;
    try {
      const about = await send.about();
      show({ status: 'signed-in', about });
      return { status: 'signed-in', about };
    } catch (error) {
      const failure = error instanceof DriveError ? error : new DriveError('bad-answer', 'unexpected');
      // Without a connection the sign-in is kept; the next try may work.
      if (failure.kind !== 'offline' && failure.kind !== 'busy') hasSignIn = false;
      if (state.status !== 'signed-out') show({ status: 'signed-out' });
      return { status: 'failed', kind: failure.kind, reason: failure.reason };
    }
  }

  /** What the main process knows: a sign-in kept from last time, and whether one can be kept. */
  async function look(): Promise<void> {
    try {
      const known = await bridge.state();
      know({ available: known.canRemember, on: known.remembered });
      if (known.signedIn && state.status === 'signed-out') {
        show({ status: 'signing-in' });
        await showWho();
      }
    } catch {
      // The card then simply offers to sign in.
    }
  }
  void look();
  // A kept sign-in that could not be checked at start (no connection) is checked once there is one.
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('online', () => { if (state.status === 'signed-out' && hasSignIn) void look(); });
  }

  return {
    getState: () => state,
    subscribe(listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    get remembers() {
      return remembers;
    },
    send,

    async signIn({ remember = false } = {}): Promise<SignInResult> {
      if (state.status === 'signing-in') return { status: 'cancelled' };
      show({ status: 'signing-in' });
      const answer = await bridge.signIn(remember && remembers.available, locale()).catch(() => ({ status: 'failed' as const, kind: 'refused' as const }));
      if (answer.status === 'signed-in') {
        know({ ...remembers, on: answer.remembered });
        return showWho();
      }
      hasSignIn = false;
      show({ status: 'signed-out' });
      return answer.status === 'failed' ? { status: 'failed', kind: answer.kind, reason: 'main' } : { status: answer.status };
    },

    cancelSignIn() {
      void bridge.cancelSignIn().catch(() => {});
    },

    async signOut() {
      forget();
      know({ ...remembers, on: false });
      await bridge.signOut().catch(() => {});
    },

    async disconnect() {
      forget();
      know({ ...remembers, on: false });
      return bridge.disconnect().catch(() => false);
    },
  };
}
