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

  /** Forget everything, in memory and on the disk. */
  function forget() {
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
    access = { value: tokens.access, until: now() + tokens.seconds * 1000 };
    refresh = tokens.refresh;
    remembered = Boolean(remember && refresh) && (await vault.save(refresh));
    if (!remembered) vault.clear();
  }

  /** Ask Google for a new short token. */
  async function renew() {
    const answer = await postForm(fetchFn, endpoints.token, {
      client_id: client.clientId,
      client_secret: client.clientSecret,
      grant_type: 'refresh_token',
      refresh_token: refresh,
    });
    if (answer.offline || answer.status >= 500 || answer.status === 429) return { offline: true };
    const tokens = answer.ok ? readTokens(answer.body) : null;
    if (!tokens) {
      // Unused for six months, or the user removed the access: it will never work again.
      forget();
      return { signedOut: true };
    }
    access = { value: tokens.access, until: now() + tokens.seconds * 1000 };
    return { token: tokens.access };
  }

  /**
   * A token for one request: `{ token }`, `{ signedOut: true }` when the user has to
   * sign in again, `{ offline: true }` when Google could not be asked.
   */
  async function accessToken() {
    if (access && now() < access.until - EARLY_MS) return { token: access.value };
    access = null;
    if (!refresh) return { signedOut: true };
    renewing ??= renew().finally(() => { renewing = null; });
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
