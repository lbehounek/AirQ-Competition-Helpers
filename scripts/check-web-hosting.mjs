#!/usr/bin/env node
/**
 * Check what a web origin actually SERVES against the bundle that was built.
 *
 *   node scripts/check-web-hosting.mjs <base-url> <public-dir>
 *
 * Run by scripts/deploy-web.sh against the deployed origin and by CI against
 * the same bundle behind scripts/serve-web.mjs. It asserts:
 *
 *  - every URL form of an entry page is the app's HTML with `no-cache`, so a
 *    deploy is picked up at once (SEC-04 / PAR-MC-N08);
 *  - a missing hashed asset is a 404 that is not cached for long, never
 *    index.html pretending to be a script;
 *  - every shipped asset arrives with its own content type and the immutable
 *    cache header. This includes MapLibre's worker, which once "loaded" as HTML
 *    and left a grey map with no error;
 *  - no Mapbox-shaped token is in ANY served page or script. The older check
 *    read only vendor-map, while tokens are inlined into the app's index chunk
 *    (SEC-20).
 *
 * Every check fails CLOSED: a request that errors is a failure, not a pass.
 * Only paths and header values are printed, never a matched token.
 *
 * NOT detected: a Mapy.com key, which has no recognisable shape. That one is
 * prevented at build time, where build-web.sh blanks the variables.
 *
 * Exit codes: 0 all pass, 1 any failure, 2 usage error.
 */

import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { LIVE_HTML_MARKER } from './check-framing-headers.mjs';
import { appPrefixes, hashedAssets } from './hosting-config.mjs';

/** Mapbox public/secret tokens are JWTs with a fixed prefix (as in build-web.sh). */
const TOKEN = /(pk|sk)\.ey[A-Za-z0-9_.-]{20,}/;

const CONTENT_TYPES = [
  [/\.m?js$/, /javascript/],
  [/\.css$/, /^text\/css/],
];

/**
 * Everything to request for a bundle: `[{ kind: 'entry'|'missing'|'asset', path }]`.
 * Throws when an app has no assets, because a check over nothing would pass.
 */
export function targetsFor(publicDir) {
  return appPrefixes(publicDir).flatMap((prefix) => {
    const names = hashedAssets(publicDir, prefix);
    if (names.length === 0) throw new Error(`no built assets under ${prefix}assets/`);
    // Sub-apps also answer deep links through their rewrite; the landing at "/"
    // has no rewrite, so an unknown path there is a genuine 404.
    const deep = prefix === '/' ? [] : [`${prefix}some-page`, `${prefix}some/deep/route`];
    return [
      ...[prefix, `${prefix}index.html`, ...deep].map((path) => ({ kind: 'entry', path })),
      // Unique per run, so no cache between us and the origin can answer.
      { kind: 'missing', path: `${prefix}assets/no-such-chunk-${Date.now()}.js` },
      ...names.map((name) => ({ kind: 'asset', path: `${prefix}assets/${name}` })),
    ];
  });
}

/**
 * Judge one response `{ status, contentType, cacheControl, body }` for a target.
 * Pure; returns the list of problems (empty = pass).
 */
export function judge({ kind, path }, { status, contentType, cacheControl, body }) {
  const problems = [];
  const want = kind === 'missing' ? 404 : 200;
  if (status !== want) problems.push(`status ${status}, expected ${want}`);
  if (kind === 'entry') {
    if (!/^text\/html\b/.test(contentType) || !LIVE_HTML_MARKER.test(body)) problems.push('not the app document');
    if (!/\bno-cache\b/.test(cacheControl)) problems.push(`cache-control "${cacheControl}", expected no-cache`);
  }
  // no-cache, not merely "not immutable": a chunk missing during a deploy or
  // before a rollback has to be asked for again on the next load.
  if (kind === 'missing' && !/\bno-cache\b/.test(cacheControl)) {
    problems.push(`a missing asset is cacheable: "${cacheControl}"`);
  }
  if (kind === 'asset') {
    const type = CONTENT_TYPES.find(([ext]) => ext.test(path))?.[1];
    if (type ? !type.test(contentType) : /^text\/html\b/.test(contentType)) {
      problems.push(`served as "${contentType}"`);
    }
    if (!/\bimmutable\b/.test(cacheControl)) problems.push(`cache-control "${cacheControl}", expected immutable`);
  }
  if (TOKEN.test(body)) problems.push('contains a Mapbox token');
  return problems;
}

/** GET one target and judge it; a failed request is itself a problem. */
async function check(baseUrl, target) {
  try {
    // `manual`: a redirect elsewhere means the intended file was not inspected.
    const response = await fetch(new URL(target.path, baseUrl), {
      redirect: 'manual',
      signal: AbortSignal.timeout(30_000),
    });
    return judge(target, {
      status: response.status,
      contentType: response.headers.get('content-type') ?? '',
      cacheControl: response.headers.get('cache-control') ?? '',
      body: await response.text(),
    });
  } catch (error) {
    return [`request failed: ${error.message}`];
  }
}

/** Check a whole bundle at an origin. Returns `[{ kind, path, problems }]`. */
export async function checkWebHosting(baseUrl, publicDir) {
  const results = [];
  // Sequential on purpose: some thirty small requests, and readable output.
  for (const target of targetsFor(publicDir)) {
    results.push({ ...target, problems: await check(baseUrl, target) });
  }
  return results;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [baseUrl, publicDir] = process.argv.slice(2);
  if (!baseUrl || !publicDir || !existsSync(join(publicDir, 'index.html'))) {
    console.error('usage: check-web-hosting.mjs <base-url> <public-dir> (public-dir must hold the built bundle)');
    process.exit(2);
  }
  const results = await checkWebHosting(baseUrl, publicDir);
  for (const { kind, path, problems } of results) {
    console.log(`${problems.length ? 'FAIL' : 'PASS'} ${kind.padEnd(7)} ${path}${problems.map((p) => `\n       ${p}`).join('')}`);
  }
  process.exit(results.some((r) => r.problems.length) ? 1 : 0);
}
