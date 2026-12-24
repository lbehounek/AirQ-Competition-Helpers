/**
 * The bundle guard must fail on every mistake it exists for: each case below
 * starts from a correct bundle and breaks one thing.
 * Run: node --test scripts/*.test.mjs
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { PAGE_TAG as TAG, VENDORED_SCRIPT, pageScript } from '../frontend/shared-usage/vitePlugin.ts';
import { checkWebBundle } from './check-web-bundle.mjs';

const PAGE = (tag = TAG, extra = '') =>
  `<!doctype html><html><head>${tag}<script type="module" src="/assets/a.js"></script>${extra}</head></html>`;

/** A correct bundle with `changes` (path → content, null = delete) applied. */
function bundle(changes = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'web-bundle-'));
  const write = (path, content) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), content);
  };
  for (const app of ['', 'photo-helper/', 'map-corridors/']) {
    write(`${app}index.html`, PAGE());
    write(`${app}assets/a.js`, 'export const pixelRatio = 2');
  }
  write('t.js', pageScript());
  for (const [path, content] of Object.entries(changes)) {
    if (content === null) unlinkSync(join(dir, path));
    else write(path, content);
  }
  return dir;
}

test('a correct bundle passes', () => {
  assert.deepEqual(checkWebBundle(bundle()), []);
});

describe('one broken thing is reported', () => {
  const cases = {
    'a page without the tag': [{ 'photo-helper/index.html': PAGE('') }, /photo-helper\/index\.html: has 0/],
    'a page with two tags': [{ 'index.html': PAGE(TAG + TAG) }, /index\.html: has 2/],
    'a tag with the sub-app prefix': [{ 'map-corridors/index.html': PAGE(TAG.replace('/t.js', '/map-corridors/t.js')) }, /has 0/],
    'a comment that explains the tag': [{ 'index.html': PAGE(TAG, '<!-- statistics -->') }, /HTML comment/],
    'a telling word in a page': [{ 'index.html': PAGE(TAG, '<meta name="analytics">') }, /contains "analytics"/],
    'a telling word in a script': [{ 'photo-helper/assets/a.js': 'send("umami")' }, /contains "umami"/],
    'the address of the statistics API': [{ 'assets/a.js': 'fetch("/api/send")' }, /contains "\/api\/send"/],
    'a telling file name': [{ 'assets/usageReports-x.js': '' }, /file name would be blocked/],
    'a missing script': [{ 't.js': null }, /t\.js: expected once.*nowhere/],
    'an edited script': [{ 't.js': '// edited' }, /differs from the script the build makes/],
    // It would report to an address of the web itself, where nobody listens.
    'the vendored script as it is': [{ 't.js': readFileSync(VENDORED_SCRIPT) }, /differs from the script the build makes/],
    // The guard took its pages from what the bundle holds, so an app that was
    // missing altogether passed (review of 2026-12-23).
    'a missing sub-app page': [{ 'photo-helper/index.html': null }, /^photo-helper\/index\.html: missing$/m],
    'a missing start page': [{ 'index.html': null }, /^index\.html: missing$/m],
    'a second copy in a sub-app': [{ 'photo-helper/t.js': '' }, /t\.js: expected once/],
  };
  for (const [what, [changes, expected]] of Object.entries(cases)) {
    test(what, () => assert.match(checkWebBundle(bundle(changes)).join('\n'), expected));
  }
});
