/**
 * What the start page may load and talk to (2027-01-01, sign-in to Google). Served by the
 * engine of Firebase Hosting with the committed firebase.json, so that the headers are
 * those a browser gets and not our reading of the globs.
 *
 * Run: node --test scripts/*.test.mjs (also in .github/workflows/test.yml).
 * Whether a real browser then lets Google's window answer is the business of the browser
 * tests (frontend/landing/e2e-web/drive-backup.spec.ts).
 */

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { REPORT_ADDRESS } from '../frontend/shared-usage/vitePlugin.ts';
import { readFirebaseJson } from './hosting-config.mjs';
import { serveWeb } from './serve-web.mjs';

/** The directives of a policy as `{ name: [sources] }`. */
const parse = (policy) => Object.fromEntries(policy.split(';').map((part) => part.trim().split(/\s+/)).map(([name, ...sources]) => [name, sources]));

let served;
const get = async (path) => {
  const response = await fetch(`${served.baseUrl}${path}`);
  await response.arrayBuffer();
  return response;
};

before(async () => {
  const root = mkdtempSync(join(tmpdir(), 'start-page-policy-'));
  for (const dir of ['assets', 'photo-helper', 'map-corridors']) mkdirSync(join(root, dir));
  for (const page of ['index.html', 'privacy.html', 'photo-helper/index.html', 'map-corridors/index.html']) writeFileSync(join(root, page), '<!doctype html><div id="root"></div>');
  writeFileSync(join(root, 'assets/index-x.js'), 'export {};\n');
  served = await serveWeb(root);
});
after(() => served.server.close());

describe('the start page', () => {
  test('gets the same policy under both of its addresses', async () => {
    const [root, named] = await Promise.all([get('/'), get('/index.html')]);
    assert.equal(root.status, 200);
    assert.ok(root.headers.get('content-security-policy').includes('script-src'));
    assert.equal(root.headers.get('content-security-policy'), named.headers.get('content-security-policy'));
    assert.equal(root.headers.get('cross-origin-opener-policy'), named.headers.get('cross-origin-opener-policy'));
  });

  test('may load and reach exactly what the sign-in and the backup need', async () => {
    const policy = parse((await get('/')).headers.get('content-security-policy'));
    assert.deepEqual(policy, {
      'default-src': ["'self'"],
      // Google's library and nothing else of Google's; no inline script, no eval.
      'script-src': ["'self'", 'https://accounts.google.com/gsi/client'],
      // The components write their styles into the page.
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:', 'blob:'],
      'font-src': ["'self'", 'data:'],
      'connect-src': ["'self'", 'https://www.googleapis.com', 'https://accounts.google.com', 'https://oauth2.googleapis.com', new URL(REPORT_ADDRESS).origin],
      'frame-src': ["'none'"],
      'object-src': ["'none'"],
      'base-uri': ["'self'"],
      'form-action': ["'none'"],
      'frame-ancestors': ["'none'"],
    });
  });

  test('keeps the window it opens for Google able to answer, and cannot be framed', async () => {
    const { headers } = await get('/');
    // No opener policy at all: `same-origin` would cut the page off from Google's window and
    // the sign-in would never end. The browser's default is what Google's library is made for.
    assert.equal(headers.get('cross-origin-opener-policy'), null);
    assert.equal(headers.get('cross-origin-embedder-policy'), null);
    assert.equal(headers.get('x-frame-options'), 'DENY');
    assert.equal(headers.get('referrer-policy'), 'strict-origin');
  });
});

describe('the other pages', () => {
  test('the privacy page runs no script and loads nothing from elsewhere', async () => {
    const policy = parse((await get('/privacy.html')).headers.get('content-security-policy'));
    assert.deepEqual(policy, {
      'default-src': ["'none'"], 'style-src': ["'unsafe-inline'"], 'img-src': ["'self'"],
      'base-uri': ["'none'"], 'form-action': ["'none'"], 'frame-ancestors': ["'none'"],
    });
  });

  test('the map, the editor, the scripts and a missing page keep the policy they had', async () => {
    for (const path of ['/photo-helper/', '/map-corridors/', '/map-corridors/some/route', '/assets/index-x.js', '/no-such-page']) {
      const { headers } = await get(path);
      assert.equal(headers.get('content-security-policy'), "frame-ancestors 'none'", path);
      assert.equal(headers.get('cross-origin-opener-policy'), null, path);
    }
  });

  test('no rule names a host of Google outside the start page', () => {
    const rules = readFirebaseJson().hosting.headers.filter(({ headers }) => JSON.stringify(headers).includes('google'));
    assert.deepEqual(rules.map(({ source }) => source), ['/', '/index.html']);
  });
});
