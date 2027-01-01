/**
 * The bundle guard must fail on every mistake it exists for: each case below
 * starts from a correct bundle and breaks one thing.
 * Run: node --test scripts/*.test.mjs
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { LAYERS } from '../frontend/shared-route-network/src/classes.ts';
import { PAGE_TAG as TAG, VENDORED_SCRIPT, pageScript } from '../frontend/shared-usage/vitePlugin.ts';
import { checkWebBundle } from './check-web-bundle.mjs';
import { sampleData, writeFiles } from './course-data.fixture.mjs';

const PAGE = (tag = TAG, extra = '') =>
  `<!doctype html><html><head>${tag}<script type="module" src="/assets/a.js"></script>${extra}</head></html>`;

const { manifest, files } = sampleData();
const older = sampleData({ airspace: '2026-06-01' });
const DATA = 'map-corridors/course-data';
/** The problems of a bundle that should hold the data of `manifest`. */
const check = (dir) => checkWebBundle(dir, manifest);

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
  write('map-corridors/assets/legSearch.worker-Ab_1.js', 'onmessage = null');
  write('map-corridors/assets/corridors.worker-Cd_2.js', 'onmessage = null');
  write('map-corridors/assets/DrawingScreen.js', 'new Worker(new URL("legSearch.worker-Ab_1.js", import.meta.url));new Worker(new URL("corridors.worker-Cd_2.js", import.meta.url))');
  write('t.js', pageScript());
  writeFiles(join(dir, DATA, manifest.version), files);
  for (const [path, content] of Object.entries(changes)) {
    if (content === null) unlinkSync(join(dir, path));
    else write(path, content);
  }
  return dir;
}

test('a correct bundle passes', () => {
  assert.deepEqual(check(bundle()), []);
});

// 2026-12-31: the build stopped by chance, whenever a hash happened to end in t.
test('a script whose hash ends in t is not the page script', () => {
  assert.deepEqual(check(bundle({ 'index.html': PAGE(TAG, '<script src="/assets/index-DPmfbPWt.js"></script>') })), []);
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
    // Without the worker the page itself searches and stands still, 2026-12-31.
    'no worker for the search': [{ 'map-corridors/assets/legSearch.worker-Ab_1.js': null }, /legSearch\.worker-\*\.js: expected once.*nowhere/],
    'no worker for the corridors': [{ 'map-corridors/assets/corridors.worker-Cd_2.js': null }, /corridors\.worker-\*\.js: expected once.*nowhere/],
    'a worker nobody starts': [{ 'map-corridors/assets/DrawingScreen.js': '' }, /legSearch\.worker-\*\.js: expected once and used/],
    // Map data of course drawing, 2026-12-30.
    'a missing tile': [{ [`${DATA}/${manifest.version}/road/75_240.bin`]: null }, /^map-corridors\/course-data\/.*road\/75_240\.bin: missing$/m],
    'a tile that is not in the index': [{ [`${DATA}/${manifest.version}/road/1_1.bin`]: 'x' }, /road\/1_1\.bin: not in index\.json/],
    'missing airspace': [{ [`${DATA}/${manifest.version}/airspace.json`]: null }, /airspace\.json: missing or unusable/],
    'data changed by hand': [{ [`${DATA}/${manifest.version}/LICENCES.txt`]: 'none' }, /content differs from the published data/],
  };
  for (const [what, [changes, expected]] of Object.entries(cases)) {
    test(what, () => assert.match(check(bundle(changes)).join('\n'), expected));
  }
});

describe('the map data of course drawing are the published ones, once (2026-12-30)', () => {
  test('a bundle without them', () => {
    const dir = bundle();
    renameSync(join(dir, DATA), `${dir}-data`);
    assert.deepEqual(check(dir), ['map-corridors/course-data/no map data for course drawing']);
  });
  test('a second, older version beside them', () => {
    const dir = bundle();
    writeFiles(join(dir, DATA, older.manifest.version), older.files);
    assert.deepEqual(check(dir), [`${DATA}/${older.manifest.version}: another version than ${manifest.version}`]);
  });
  test('only an older version', () => {
    const problems = checkWebBundle(bundle(), older.manifest).join('\n');
    assert.match(problems, /another version than 2026-12-01/);
    assert.match(problems, /2026-12-01-[0-9a-f]{8}: missing/);
  });
  // The check refuses words like "track" in a path; a layer called so was the reason for `lane`.
  test('no name of a layer is refused as a file name', () => {
    assert.ok(LAYERS.length > 1 && [...files.keys()].some((name) => name.startsWith('lane/')));
    assert.deepEqual(check(bundle()).filter((p) => p.includes('would be blocked')), []);
  });
});
