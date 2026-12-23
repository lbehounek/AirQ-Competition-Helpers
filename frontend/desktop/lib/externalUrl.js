// The single gate for handing an address to the operating system (SEC-11,
// UX-N13). `shell.openExternal` starts whatever program is registered for a
// scheme, so `file:` or a custom protocol reaching it means running something on
// the user's computer. Links in this app only ever need a browser or a mail
// client.

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);

/** Parse an address; null when it is not a valid absolute URL. */
function parseUrl(url) {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** May this address be opened outside the app? */
function isSafeExternalUrl(url) {
  const parsed = typeof url === 'string' ? parseUrl(url) : null;
  return parsed !== null && EXTERNAL_PROTOCOLS.has(parsed.protocol);
}

/**
 * Open an address in the user's browser or mail client if its scheme is allowed.
 *
 * Returns whether it was handed over. `openExternal` is injected (Electron's
 * `shell.openExternal`) and its rejection is logged, because no caller awaits it.
 */
function openExternalSafely(url, openExternal, log = console) {
  if (!isSafeExternalUrl(url)) {
    log.warn('Blocked opening an address with a disallowed scheme');
    return false;
  }
  Promise.resolve(openExternal(url)).catch((err) => log.warn('openExternal failed:', err));
  return true;
}

/**
 * `will-navigate` policy: the window itself may only move within `app:`.
 *
 * Returns true when the navigation stays in the app. Anything else is cancelled
 * first, so that an address which fails to parse is blocked rather than allowed
 * by the exception, and then opened outside if its scheme permits.
 */
function handleNavigation(event, url, openExternal, log = console) {
  if (parseUrl(url)?.protocol === 'app:') return true;
  event.preventDefault();
  openExternalSafely(url, openExternal, log);
  return false;
}

module.exports = { isSafeExternalUrl, openExternalSafely, handleNavigation };
