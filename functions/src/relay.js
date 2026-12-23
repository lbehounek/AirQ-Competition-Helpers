/**
 * First-party relay for the web apps' usage statistics (self-hosted Umami),
 * reached at POST /c.php through a Firebase Hosting rewrite.
 *
 * The page script posts `p=BASE64(JSON)` with one-letter field names to our own
 * origin; this module checks it, removes what must not be stored and forwards it.
 * Design and reasons: docs/architecture/web-statistics-design.md.
 *
 * What it guarantees, whatever a client sends:
 *  - only our website id and hostnames are forwarded: it is no open proxy;
 *  - only known fields are forwarded, in a known shape;
 *  - the page address is one of three constants. The apps carry the competition
 *    id in the query string, and a competition must never reach the statistics;
 *  - an event, its fields and their values are entries of the catalogue
 *    (catalogue.json) or of the page script's own short list below. Free within
 *    their pattern are only the browser language, the screen size and the origin
 *    of another site (a link's target or the referrer);
 *  - THIS CODE never logs the payload or the visitor's address. Google's request
 *    log is separate; see the design document, § Privacy.
 *
 * Standard library only, no state.
 */

import { isIP } from 'node:net';

// Generated from the types in frontend/shared-usage/src/events.ts by the test
// catalogue.test.ts there, which also fails when the two differ.
import CATALOGUE from './catalogue.json' with { type: 'json' };

/** Largest accepted request body. A page view has about 300 bytes. */
export const MAX_BODY_BYTES = 8 * 1024;

/** How long the statistics server may take before the report is given up. */
export const TIMEOUT_MS = 3_000;

// Standard base64, exactly as btoa() in the page script writes it.
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
const UUID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;
const SCREEN = /^\d{1,5}x\d{1,5}$/;
// Language, optional script, optional region: cs, cs-CZ, zh-Hant-TW, es-419.
const LANGUAGE = /^[a-z]{2,3}(?:-[a-z]{4})?(?:-(?:[a-z]{2}|\d{3}))?$/i;
const INGEST_KEY = /^[A-Za-z0-9_-]{16,128}$/;

/** A field whose value is an address, of which only the origin is stored. */
const ORIGIN = Symbol('origin');

/**
 * Every event that may be stored, as `{ event: { field: allowed values } }`: our
 * catalogue and the five events the page script sends by itself. That script
 * also sends the text of a clicked link, the e-mail address, the phone number and
 * the file name; those fields are missing here on purpose.
 */
const EVENTS = {
  ...CATALOGUE,
  scroll_depth: { percent: [25, 50, 75, 90] },
  external_link: { url: ORIGIN },
  cta_email: {},
  cta_phone: {},
  file_download: {},
};

/** Type-checked `test`: a RegExp would accept an array or a number by its text. */
const matches = (pattern, value) => typeof value === 'string' && pattern.test(value);

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

/** `raw` parsed as an http(s) URL, or null. */
function parseUrl(raw, base) {
  if (typeof raw !== 'string') return null;
  try {
    const url = new URL(raw, base);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

/**
 * Which of our three pages an address belongs to. A constant is returned, never
 * a part of the input: Hosting answers any path below a sub-app, so the path
 * could carry an id just like the query string does.
 */
export function pagePath(raw) {
  const { pathname } = parseUrl(raw, 'https://example.com') ?? { pathname: '/' };
  return ['/photo-helper/', '/map-corridors/'].find((app) => `${pathname}/`.startsWith(app)) ?? '/';
}

/**
 * Where the visitor came from: only the origin, because the rest of an address
 * can contain anything. '' when there is none. Our own pages are no exception:
 * the Referrer-Policy in firebase.json already cuts the path there.
 */
export function scrubReferrer(raw) {
  const url = parseUrl(raw);
  return url ? `${url.origin}/` : '';
}

/**
 * Data of a known event reduced to the fields and values it may have; undefined
 * when nothing is left. Walks the allowed fields, not the ones that were sent.
 */
export function scrubData(name, data) {
  if (!isPlainObject(data)) return undefined;
  const kept = Object.entries(EVENTS[name]).flatMap(([field, allowed]) => {
    const value = Object.hasOwn(data, field) ? data[field] : undefined;
    if (allowed !== ORIGIN) return allowed.includes(value) ? [[field, value]] : [];
    const url = parseUrl(value);
    return url ? [[field, url.origin]] : [];
  });
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

/**
 * Turn the `p` form field into the statistics server's payload.
 *
 * Returns `{ payload }`, `{ reject: 400 }` for something our page script cannot
 * have sent, or `{ reject: 204 }` for a proper report that is not ours to store
 * (other website, other hostname, unknown event name).
 *
 * The page title is not forwarded: it is a translated constant and would add
 * nothing to the page address.
 */
export function decodeReport(encoded, { websiteId, hostnames }) {
  const malformed = { reject: 400 };
  const dropped = { reject: 204 };
  if (!matches(BASE64, encoded)) return malformed;

  let report;
  try {
    report = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'));
  } catch {
    return malformed;
  }
  if (!isPlainObject(report)) return malformed;

  const { h: hostname, l: language, r: referrer, s: screen, u: url, w: website, n: name, d: data } = report;
  if (!matches(UUID, website) || typeof hostname !== 'string') return malformed;
  if (website !== websiteId || !hostnames.includes(hostname)) return dropped;
  // hasOwn: a name such as `constructor` must not find something inherited.
  if (name !== undefined && !(typeof name === 'string' && Object.hasOwn(EVENTS, name))) return dropped;

  const eventData = name === undefined ? undefined : scrubData(name, data);
  return {
    payload: {
      website,
      hostname,
      url: pagePath(url),
      referrer: scrubReferrer(referrer),
      ...(matches(LANGUAGE, language) ? { language } : {}),
      ...(matches(SCREEN, screen) ? { screen } : {}),
      ...(name === undefined ? {} : { name }),
      ...(eventData ? { data: eventData } : {}),
    },
  };
}

/**
 * The visitor's address: the LEFT-most entry of X-Forwarded-For. Behind Firebase
 * Hosting that is the client, followed by Google's own hops, whose number is not
 * documented. A client can forge it, which only distorts the statistics, and
 * those accept anonymous reports anyway. Returns a bare IPv4/IPv6 or null.
 */
export function clientIpFrom(forwardedFor) {
  const first = typeof forwardedFor === 'string' ? forwardedFor.split(',')[0].trim() : '';
  // An IPv4 address seen by a dual-stack socket.
  const bare = first.startsWith('::ffff:') && isIP(first.slice(7)) === 4 ? first.slice(7) : first;
  return isIP(bare) ? bare : null;
}

/** The endpoint on the statistics server, or null when no address is configured. */
function endpointOf(backendUrl) {
  const url = parseUrl(backendUrl);
  return url ? new URL('/api/send', url.origin).href : null;
}

/**
 * Create the HTTP handler `(req, res) => Promise<void>` for Cloud Functions.
 *
 * `backendUrl` and `ingestKey` are functions, because secrets can be read only
 * while a request is served. Without a usable key the report goes out without
 * the header; without an address nothing is sent.
 *
 * Status codes, always with an empty body: 204 sent or dropped on purpose,
 * 400 malformed, 405 not a POST, 413 too large, 502 the statistics server failed.
 * The empty 204 has a second purpose: the page script stores a token in the
 * visitor's browser only when it gets a 200 with a body.
 */
export function createRelay({
  websiteId,
  hostnames,
  backendUrl,
  ingestKey,
  fetchImpl = fetch,
  timeoutMs = TIMEOUT_MS,
  log = console,
}) {
  let warned = false;
  /** Say once per instance that the setup is incomplete, without the value. */
  const warnOnce = (message) => {
    if (!warned) log.warn(message);
    warned = true;
  };

  /** Forward one checked payload; resolves to the status for the visitor. */
  async function forward(payload, { userAgent, clientIp }) {
    const endpoint = endpointOf(backendUrl());
    if (!endpoint) {
      warnOnce('relay: UMAMI_BACKEND_URL is not a URL, reports are dropped');
      return 204;
    }
    const key = ingestKey();
    const hasKey = matches(INGEST_KEY, key);
    if (!hasKey) warnOnce('relay: UMAMI_INGEST_KEY is not set or malformed, sending without it');

    try {
      const response = await fetchImpl(endpoint, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          // Browser and device are derived from it, so it must be the visitor's.
          'user-agent': userAgent || 'Mozilla/5.0',
          ...(clientIp ? { 'x-forwarded-for': clientIp } : {}),
          ...(hasKey ? { 'x-ingest-key': key } : {}),
        },
        // The address has to be in the payload, too: the proxy in front of the
        // statistics server overwrites X-Forwarded-For with ours, and then every
        // visitor would come from one Google data centre. `payload` never holds
        // an `ip` from the client, see decodeReport.
        body: JSON.stringify({ type: 'event', payload: clientIp ? { ...payload, ip: clientIp } : payload }),
        signal: AbortSignal.timeout(timeoutMs),
        redirect: 'error',
      });
      await response.body?.cancel();
      if (response.ok) return 204;
      log.error(`relay: the statistics server answered ${response.status}`);
      return 502;
    } catch (error) {
      // The name only (TimeoutError, TypeError): a message can hold the address.
      log.error(`relay: sending failed (${error?.name ?? 'unknown'})`);
      return 502;
    }
  }

  /** Decide the status for one request. */
  async function handle(req) {
    if (req.method !== 'POST') return 405;
    // The platform parses the body before we see it; `rawBody` is what arrived.
    if ((req.rawBody?.length ?? 0) > MAX_BODY_BYTES) return 413;
    const decoded = decodeReport(req.body?.p, { websiteId, hostnames });
    if (decoded.reject) return decoded.reject;
    return forward(decoded.payload, {
      userAgent: req.get('user-agent'),
      clientIp: clientIpFrom(req.get('x-forwarded-for')),
    });
  }

  return async (req, res) => {
    const status = await handle(req);
    res.set('Cache-Control', 'no-store');
    res.status(status).end();
  };
}
