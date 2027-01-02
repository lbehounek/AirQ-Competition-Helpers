// The tokens of Google in the Windows app. They live here, in the main process, and
// nowhere else: a page of the app never gets one (see driveGate.js for what a page
// may ask instead).
//
//  - The short token (about an hour) is only ever in memory.
//  - The long-term one is in memory until the app closes; on the disk only when the
//    user ticked "stay signed in", and then encrypted (driveVault.js).
//  - Documentation, read 2027-01-01: developers.google.com/identity/protocols/oauth2/native-app
//    ("Refreshing an access token", "Revoking a token").

const { postForm, readTokens } = require('./driveOAuth');

/** A token is renewed this long before Google would refuse it. */
const EARLY_MS = 60_000;

/**
 * @param {object} deps
 * @param {{clientId: string, clientSecret: string}} deps.client
 * @param {object} deps.endpoints addresses of Google
 * @param {typeof fetch} deps.fetch
 * @param {object} deps.vault driveVault
 * @param {() => number} [deps.now]
 */
function createDriveTokens({ client, endpoints, fetch: fetchFn, vault, now = Date.now }) {
  /** @type {{ value: string, until: number } | null} */
  let access = null;
  /** @type {string | null} */
  let refresh = null;
  let remembered = false;
  /** One renewal at a time: two at once could leave the older token in place. */
  let renewing = null;
  /**
   * Raised by every sign-in and every sign-out. An answer or a write that began under
   * an older number belongs to a sign-in that has ended, and changes nothing any more.
   */
  let generation = 0;

  /** Forget everything, in memory and on the disk. */
  function forget() {
    generation++;
    renewing = null;
    access = null;
    refresh = null;
    remembered = false;
    vault.clear();
  }

  /** Take the kept token from the disk, once, when the app starts. */
  async function restore() {
    const kept = await vault.load();
    if (kept) {
      refresh = kept;
      remembered = true;
    }
    return remembered;
  }

  /**
   * Tokens of a sign-in that just ended. With `remember` the long-term one goes to
   * the disk, encrypted; without, whatever was there is removed.
   */
  async function adopt(tokens, remember) {
    const mine = ++generation;
    renewing = null;
    access = { value: tokens.access, until: now() + tokens.seconds * 1000 };
    refresh = tokens.refresh;
    remembered = false;
    const saved = Boolean(remember && refresh) && (await vault.save(refresh));
    // Signed out, or signed in as somebody else, while the disk was being written: what
    // was written belongs to nobody any more (unless the newer sign-in wrote its own).
    if (mine !== generation) {
      if (saved && !remembered) vault.clear();
      return;
    }
    remembered = saved;
    if (!remembered) vault.clear();
  }

  /** Ask Google for a new short token. */
  async function renew() {
    const mine = generation;
    const answer = await postForm(fetchFn, endpoints.token, {
      client_id: client.clientId,
      client_secret: client.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refresh,
    });
    // The answer belongs to a sign-in that has ended meanwhile (signed out, disconnected,
    // somebody else signed in): it must neither bring the old user back nor end the new one.
    if (mine !== generation) return { signedOut: true };
    const tokens = answer.ok ? readTokens(answer.body) : null;
    if (tokens) {
      access = { value: tokens.access, until: now() + tokens.seconds * 1000 };
      return { token: tokens.access };
    }
    // Google's own word that it will never work again: unused for six months, or the user
    // removed the access. Only that ends a kept sign-in. A cut answer, an answer that
    // cannot be read or any other refusal is trouble that may pass.
    if (answer.status === 400 && answer.body && answer.body.error === 'invalid_grant') {
      forget();
      return { signedOut: true };
    }
    return { offline: true };
  }

  /**
   * A token for one request: `{ token }`, `{ signedOut: true }` when the user has to
   * sign in again, `{ offline: true }` when Google could not be asked.
   */
  async function accessToken() {
    if (access && now() < access.until - EARLY_MS) return { token: access.value };
    access = null;
    if (!refresh) return { signedOut: true };
    if (!renewing) {
      const started = renew().finally(() => { if (renewing === started) renewing = null; });
      renewing = started;
    }
    return renewing;
  }

  /** Google refused the short token before its time: do not offer it again. */
  function dropAccess(token) {
    if (access?.value === token) access = null;
  }

  /**
   * End the permission at Google, for every computer, and forget it here. Resolves
   * whether Google confirmed; it is forgotten here either way.
   */
  async function revoke() {
    const token = refresh ?? access?.value ?? null;
    forget();
    if (!token) return false;
    // In the body, never in the address: addresses end up in logs.
    const answer = await postForm(fetchFn, endpoints.revoke, { token });
    return answer.ok === true;
  }

  return {
    restore,
    adopt,
    accessToken,
    dropAccess,
    forget,
    revoke,
    /** Whether there is anything to work with; not whether Google still accepts it. */
    isSignedIn: () => refresh !== null || (access !== null && now() < access.until - EARLY_MS),
    isRemembered: () => remembered,
  };
}

module.exports = { createDriveTokens };
