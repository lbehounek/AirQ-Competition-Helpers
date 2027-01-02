// Signing in to Google from the Windows app: the system browser asks the user, and
// the answer comes back to an address this computer alone can reach.
//
// Documentation, read 2027-01-01: developers.google.com/identity/protocols/oauth2/native-app
// ("Loopback IP address", "Step 1: Generate a code verifier and challenge" to
// "Step 5: Exchange authorization code"). Google requires the system browser for it;
// a window of the app itself is refused.
//
//  - The app listens on 127.0.0.1 only, on a port the system picks, for one answer,
//    and for five minutes at most. Nothing else on the network can reach it.
//  - `state` ties the answer to this very attempt, and PKCE (S256) makes the one-time
//    code worthless to anybody who reads it from the browser's history.
//  - Nothing here is written to a log: not the code, not a token, not the address.

const http = require('http');
const nodeCrypto = require('crypto');
const { DRIVE_FILE_SCOPE } = require('./driveClient');

/** How long the app waits for the browser. */
const SIGN_IN_MINUTES = 5;

/** What the browser shows at the end. No script, nothing loaded, nothing about the user. */
const PAGE_TEXTS = {
  cz: { done: 'Hotovo, vraťte se do aplikace.', refused: 'Přihlášení jste nepovolili. Vraťte se do aplikace.', unknown: 'Tato adresa k ničemu neslouží.', close: 'Toto okno můžete zavřít.' },
  en: { done: 'Done, go back to the app.', refused: 'You did not allow the sign-in. Go back to the app.', unknown: 'This address is good for nothing.', close: 'You can close this window.' },
};

/** The page for the browser. `locale` falls back to Czech, as the app does. */
function answerPage(locale, kind) {
  const t = PAGE_TEXTS[locale] ?? PAGE_TEXTS.cz;
  const lang = locale === 'en' ? 'en' : 'cs';
  return `<!doctype html><html lang="${lang}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">`
    + '<title>AirQ Competition Helpers</title><style>body{font:16px/1.5 system-ui,sans-serif;color:#1a2233;background:#f8fafc;margin:0;display:grid;place-items:center;min-height:100vh}'
    + 'main{background:#fff;border:1px solid #d9e0ea;border-radius:16px;padding:32px 40px;max-width:420px;text-align:center}h1{font-size:20px;margin:0 0 8px}p{margin:0;color:#4a5568}</style></head>'
    + `<body><main><h1>${t[kind]}</h1>${kind === 'unknown' ? '' : `<p>${t.close}</p>`}</main></body></html>`;
}

/** Headers of every answer to the browser: nothing kept, nothing run, nothing sent on. */
const PAGE_HEADERS = {
  'content-type': 'text/html; charset=utf-8',
  'cache-control': 'no-store',
  'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  'referrer-policy': 'no-referrer',
  'x-content-type-options': 'nosniff',
};

const base64url = (bytes) => Buffer.from(bytes).toString('base64url');

/** A new attempt: the secret of PKCE, what Google gets of it, and the `state`. */
function newAttempt(randomBytes = nodeCrypto.randomBytes) {
  const verifier = base64url(randomBytes(32)); // 43 characters, the documented minimum
  const challenge = nodeCrypto.createHash('sha256').update(verifier).digest('base64url');
  return { verifier, challenge, state: base64url(randomBytes(24)) };
}

/** The address the browser is sent to. */
function authAddress(endpoints, client, attempt, redirectUri) {
  const url = new URL(endpoints.auth);
  url.search = new URLSearchParams({
    client_id: client.clientId,
    redirect_uri: redirectUri,
    response_type: 'code',
    scope: DRIVE_FILE_SCOPE,
    code_challenge: attempt.challenge,
    code_challenge_method: 'S256',
    state: attempt.state,
    // Always ask which account: the computer may be a shared one.
    prompt: 'select_account',
  }).toString();
  return url.href;
}

/** Same length or not, compared without telling how much of it was right. */
function sameText(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  return left.length === right.length && nodeCrypto.timingSafeEqual(left, right);
}

/**
 * Wait for the browser's one answer on 127.0.0.1.
 *
 * Resolves `{ redirectUri, answer, stop }` as soon as it listens; `answer` resolves with
 * `{ code }`, `{ denied: true }`, `{ cancelled: true }` (the signal) or
 * `{ timedOut: true }`. The server is closed before `answer` resolves, whatever the
 * outcome, so a second answer finds nobody there.
 */
function listenForAnswer({ state, locale, signal, timeoutMs = SIGN_IN_MINUTES * 60_000, createServer = http.createServer }) {
  return new Promise((ready, failed) => {
    let finish;
    const answer = new Promise((resolve) => { finish = resolve; });
    const server = createServer((request, response) => {
      const page = (status, kind) => {
        response.writeHead(status, { ...PAGE_HEADERS, connection: 'close' });
        response.end(answerPage(locale, kind));
      };
      const { port } = server.address();
      // Only a browser that was sent here by name: another page cannot reach it through a made-up host name.
      if (request.method !== 'GET' || request.headers.host !== `127.0.0.1:${port}`) return page(400, 'unknown');
      // `//` and the like are no address at all; whoever sends it gets the same answer
      // as any other stranger, and the main process does not stumble over it.
      let url;
      try {
        url = new URL(request.url, `http://127.0.0.1:${port}`);
      } catch {
        return page(400, 'unknown');
      }
      const given = url.searchParams;
      // Anything without this attempt's `state` is not the answer; the wait goes on.
      if (url.pathname !== '/' || !sameText(given.get('state') ?? '', state)) return page(400, 'unknown');
      const code = given.get('code');
      if (given.has('error') || !code || code.length > 2048) {
        page(200, 'refused');
        return end({ denied: true });
      }
      page(200, 'done');
      return end({ code });
    });
    const timer = setTimeout(() => end({ timedOut: true }), timeoutMs);
    const onAbort = () => end({ cancelled: true });
    function end(result) {
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      // No new connection from now on; the one that is being answered may finish.
      server.close();
      server.closeIdleConnections?.();
      finish(result);
    }
    server.once('error', failed);
    // Port 0: the system picks a free one. The host is given by number on purpose:
    // "localhost" may mean another address, or be answered by somebody else.
    server.listen(0, '127.0.0.1', () => {
      if (signal?.aborted) onAbort();
      else signal?.addEventListener('abort', onAbort, { once: true });
      ready({ redirectUri: `http://127.0.0.1:${server.address().port}`, answer, stop: onAbort });
    });
  });
}

/** What Google's token address answered, with every field checked. Null when it is not one. */
function readTokens(body) {
  const { access_token: access, expires_in: seconds, refresh_token: refresh, scope } = typeof body === 'object' && body !== null ? body : {};
  if (typeof access !== 'string' || access.length < 8 || access.length > 4096) return null;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) return null;
  if (refresh !== undefined && (typeof refresh !== 'string' || refresh.length < 8 || refresh.length > 4096)) return null;
  return { access, seconds, refresh: refresh ?? null, scopes: typeof scope === 'string' ? scope.split(' ') : [] };
}

/**
 * One form sent to Google's token address. Resolves `{ ok, status, body }`; `offline`
 * when there was no answer. Nothing of the answer is logged.
 */
async function postForm(fetchFn, address, fields, signal) {
  try {
    const response = await fetchFn(address, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(fields).toString(),
      signal,
    });
    return { ok: response.ok, status: response.status, body: await response.json().catch(() => null) };
  } catch {
    return { offline: true };
  }
}

/**
 * The whole sign-in. Never rejects. Resolves one of
 *   { status: 'signed-in', tokens: { access, seconds, refresh } }
 *   { status: 'cancelled' }   the user went back, or the five minutes are over
 *   { status: 'denied' }      the user said no, or left Drive unticked
 *   { status: 'failed', kind: 'offline' | 'refused' | 'bad-answer' }
 *
 * @param {object} deps
 * @param {{clientId: string, clientSecret: string}} deps.client
 * @param {object} deps.endpoints addresses of Google (driveClient.GOOGLE)
 * @param {(url: string) => Promise<void>} deps.openBrowser opens the system browser
 * @param {typeof fetch} deps.fetch
 * @param {string} [deps.locale] language of the page the browser ends on
 * @param {AbortSignal} [deps.signal] the user's Cancel
 */
async function signInWithGoogle({ client, endpoints, openBrowser, fetch: fetchFn, locale = 'cz', signal, timeoutMs, randomBytes }) {
  const attempt = newAttempt(randomBytes);
  let listening;
  try {
    listening = await listenForAnswer({ state: attempt.state, locale, signal, timeoutMs });
  } catch {
    return { status: 'failed', kind: 'refused' };
  }
  try {
    await openBrowser(authAddress(endpoints, client, attempt, listening.redirectUri));
  } catch {
    // No browser: nobody will ever answer, so do not leave the port open.
    listening.stop();
    return { status: 'failed', kind: 'refused' };
  }
  const answer = await listening.answer;
  if (answer.cancelled || answer.timedOut) return { status: 'cancelled' };
  if (answer.denied) return { status: 'denied' };

  const exchanged = await postForm(fetchFn, endpoints.token, {
    client_id: client.clientId,
    client_secret: client.clientSecret,
    code: answer.code,
    code_verifier: attempt.verifier,
    grant_type: 'authorization_code',
    redirect_uri: listening.redirectUri,
  }, signal);
  if (signal?.aborted) return { status: 'cancelled' };
  if (exchanged.offline) return { status: 'failed', kind: 'offline' };
  if (!exchanged.ok) return { status: 'failed', kind: exchanged.status >= 500 ? 'offline' : 'refused' };
  const tokens = readTokens(exchanged.body);
  if (!tokens) return { status: 'failed', kind: 'bad-answer' };
  // Google lets the user untick a permission. Without Drive there is nothing to do here.
  if (!tokens.scopes.includes(DRIVE_FILE_SCOPE)) return { status: 'denied' };
  return { status: 'signed-in', tokens: { access: tokens.access, seconds: tokens.seconds, refresh: tokens.refresh } };
}

module.exports = { SIGN_IN_MINUTES, answerPage, authAddress, listenForAnswer, newAttempt, postForm, readTokens, signInWithGoogle };
