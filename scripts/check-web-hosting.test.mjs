/**
 * Regression tests, 2026-12-23: SEC-04 / PAR-MC-N08 (missing chunks answered
 * with index.html and cached for a year, entry pages cached for an hour) and
 * SEC-20 (token check read one chunk only).
 *
 * Run: node --test scripts/*.test.mjs (also in .github/workflows/test.yml).
 * Needs `pnpm install` in frontend/: the COMMITTED firebase.json is served by
 * superstatic, the Firebase Hosting emulator's own engine, so the globs are
 * read by the real matcher and not by an imitation of it.
 */

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { checkWebHosting } from './check-web-hosting.mjs';
import { REPO_ROOT } from './hosting-config.mjs';
import { serveWeb } from './serve-web.mjs';

const HTML = '<!doctype html><div id="root"></div>';
// Assembled at run time so that no secret scanner mistakes it for a real token.
const FAKE_TOKEN = ['pk', `ey${'J'.repeat(40)}`].join('.');

/** Write a small bundle with the real layout and return its directory. */
function writeBundle(overrides = {}) {
  const dir = join(mkdtempSync(join(tmpdir(), 'web-hosting-')), 'public');
  const files = {
    'index.html': HTML,
    't.js': '// page script',
    'assets/index-AAAA1111.js': 'export {}',
    'photo-helper/index.html': HTML,
    'photo-helper/vite.svg': '<svg xmlns="http://www.w3.org/2000/svg"/>',
    'photo-helper/assets/index-BBBB_-22.js': 'export {}',
    'photo-helper/assets/index-CCCC3333.css': 'body{}',
    'map-corridors/index.html': HTML,
    'map-corridors/assets/index-DDDD4444.js': 'export {}',
    'map-corridors/assets/vendor-map-EEEE5555.js': 'export {}',
    ...overrides,
  };
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}

const failuresOf = (results) =>
  results.filter((r) => r.problems.length).map((r) => `${r.kind} ${r.path}: ${r.problems.join('; ')}`);

describe('committed firebase.json served by the Hosting engine (SEC-04 / PAR-MC-N08, 2026-12-23)', () => {
  const dir = writeBundle();
  let served;
  before(async () => { served = await serveWeb(dir); });
  after(() => served.server.close());
  const get = async (path) => {
    const res = await fetch(new URL(path, served.baseUrl));
    return { status: res.status, referrerPolicy: res.headers.get('referrer-policy'), cache: res.headers.get('cache-control'), type: res.headers.get('content-type') };
  };

  test('entry pages, missing chunks and shipped assets all behave', async () => {
    assert.deepEqual(failuresOf(await checkWebHosting(served.baseUrl, dir)), []);
  });

  for (const app of ['photo-helper', 'map-corridors']) {
    test(`a chunk removed by a deploy is an uncached 404 under /${app}/`, async () => {
      const { status, cache } = await get(`/${app}/assets/detect-GONE0000.js`);
      assert.equal(status, 404);
      assert.equal(cache, 'no-cache');
    });
    test(`/${app}/ is revalidated with and without a query, as the landing links it`, async () => {
      assert.equal((await get(`/${app}/`)).cache, 'no-cache');
      assert.equal((await get(`/${app}/?competitionId=x&discipline=rally`)).cache, 'no-cache');
    });
  }

  test('a file without a hash in its name is not frozen for a year', async () => {
    const { status, cache, type } = await get('/photo-helper/vite.svg');
    assert.deepEqual({ status, cache, type }, { status: 200, cache: 'no-cache', type: 'image/svg+xml' });
  });

  // Review of 2026-12-23: the apps carry the competition id in their address, and
  // the browser sent that whole address as Referer with every usage report, from
  // where the access log of the receiving host could keep it. `no-referrer` would
  // be too much: map providers check the origin.
  test('requests from any page name only the origin they come from', async () => {
    for (const path of ['/', '/photo-helper/?competitionId=x', '/map-corridors/?competitionId=x', '/map-corridors/deep/link', '/nope']) {
      assert.equal((await get(path)).referrerPolicy, 'strict-origin', path);
    }
  });

  // The page script reports to a real host from wherever it runs.
  test('a local copy of the web does not serve the page script unless asked to', async () => {
    assert.equal((await get('/t.js')).status, 404);
    const { server, baseUrl } = await serveWeb(dir, { pageScript: true });
    const { status } = await fetch(new URL('/t.js', baseUrl));
    server.close();
    assert.equal(status, 200);
  });

  // Review of 2026-12-24: this script started the Firebase emulator, which serves
  // the page script, so pages opened for a test reported to the real host.
  test('`pnpm hosting:emulate` starts this server, without the page script', () => {
    const { scripts } = JSON.parse(readFileSync(join(REPO_ROOT, 'frontend/package.json'), 'utf8'));
    assert.match(scripts['hosting:emulate'], /^node \.\.\/scripts\/serve-web\.mjs \.\.\/public \d+$/);
  });

  test('the server listens on loopback only', () => {
    assert.equal(served.server.address().address, '127.0.0.1');
  });
});

describe('the check itself catches a bad origin', () => {
  /** Serve a bundle under another hosting config and list what the check reports. */
  const problemsWith = async (dir, hosting) => {
    const { server, baseUrl } = await serveWeb(dir, hosting ? { firebaseJson: { hosting } } : {});
    try {
      return failuresOf(await checkWebHosting(baseUrl, dir));
    } finally {
      server.close();
    }
  };

  test('the config that was live on 2026-12-23 is reported', async () => {
    const problems = await problemsWith(writeBundle(), {
      rewrites: ['photo-helper', 'map-corridors'].map((app) => ({ source: `/${app}/**`, destination: `/${app}/index.html` })),
      headers: [
        { source: '**/*.@(js|css)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
        { source: '**/index.html', headers: [{ key: 'Cache-Control', value: 'no-cache' }] },
      ],
    });
    for (const app of ['photo-helper', 'map-corridors']) {
      assert.ok(problems.some((p) => p.startsWith(`missing /${app}/assets/`) && p.includes('status 200')), problems.join('\n'));
      assert.ok(problems.some((p) => p.startsWith(`entry /${app}/: `) && p.includes('expected no-cache')));
    }
    // The landing has no rewrite, but its 404 was still marked immutable.
    assert.ok(problems.some((p) => p.startsWith('missing /assets/') && p.includes('immutable')));
  });

  test('SEC-20: a token in the app chunk, not vendor-map, is found and never printed', async () => {
    const dir = writeBundle({ 'map-corridors/assets/index-DDDD4444.js': `const t="${FAKE_TOKEN}"` });
    const problems = await problemsWith(dir);
    assert.deepEqual(problems, ['asset /map-corridors/assets/index-DDDD4444.js: contains a Mapbox token']);
  });

  test('an unreachable origin fails every request instead of passing', async () => {
    const dir = writeBundle();
    const { server, baseUrl } = await serveWeb(dir);
    await new Promise((done) => server.close(done));
    const results = await checkWebHosting(baseUrl, dir);
    assert.ok(results.length > 10 && results.every((r) => r.problems.length > 0));
  });

  test('a bundle without assets is an error, not a clean result', async () => {
    const dir = join(mkdtempSync(join(tmpdir(), 'web-hosting-')), 'public');
    mkdirSync(dir);
    writeFileSync(join(dir, 'index.html'), HTML);
    await assert.rejects(checkWebHosting('http://127.0.0.1:9', dir), /no built assets/);
  });
});
