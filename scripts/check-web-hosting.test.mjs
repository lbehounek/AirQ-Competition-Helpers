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
import { mkdirSync, mkdtempSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { gunzipSync } from 'node:zlib';

import { checkWebHosting, judge, targetsFor } from './check-web-hosting.mjs';
import { sampleData, writeFiles } from './course-data.fixture.mjs';
import { IMMUTABLE, MAX_SOURCE, REPO_ROOT, buildHostingConfig, courseDataFiles, readFirebaseJson } from './hosting-config.mjs';
import { serveWeb } from './serve-web.mjs';

const HTML = '<!doctype html><div id="root"></div>';
// Assembled at run time so that no secret scanner mistakes it for a real token.
const FAKE_TOKEN = ['pk', `ey${'J'.repeat(40)}`].join('.');

const sample = sampleData();
const DATA = `/map-corridors/course-data/${sample.manifest.version}/`;

/** Write a small bundle with the real layout and return its directory. */
function writeBundle(overrides = {}, data = sample) {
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
  writeFiles(join(dir, 'map-corridors/course-data', data.manifest.version), data.files);
  return dir;
}

const failuresOf = (results) =>
  results.filter((r) => r.problems.length).map((r) => `${r.kind} ${r.path}: ${r.problems.join('; ')}`);

// 2027-01-01: on a preview channel the whole map tool and nearly all map data were `no-cache`. Hosting ignores a rule
// with a long source, without a word, and the engine used in these tests obeys it, so only the length can be tested.
describe('the rules for shipped files stay short enough for Hosting (2027-01-01)', () => {
  const chunks = Array.from({ length: 40 }, (_, i) => `vendor-something-long-${i}-AAAA1111.js`);
  const tooLong = `${'x'.repeat(MAX_SOURCE)}.js`;
  const dir = writeBundle(Object.fromEntries([...chunks, tooLong].map((name) => [`map-corridors/assets/${name}`, 'export {}'])));
  const sources = buildHostingConfig(readFirebaseJson(), dir).hosting.headers
    .filter(({ headers }) => headers.some(({ value }) => value === IMMUTABLE)).map(({ source }) => source);

  test('no rule is longer than what Hosting was seen to obey', () => {
    assert.ok(MAX_SOURCE <= 390);
    assert.deepEqual(sources.filter((source) => source.length > MAX_SOURCE), []);
  });
  test('each shipped file is named exactly once, one with a too long name not at all', () => {
    const named = sources.filter((source) => source.startsWith('/map-corridors/assets/')).flatMap((source) => source.slice(source.indexOf('@(') + 2, -1).split('|'));
    assert.deepEqual(named.sort(), ['index-DDDD4444.js', 'vendor-map-EEEE5555.js', ...chunks].sort());
  });
});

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

  // 2026-12-30: a missing tile must not be index.html, which a page would take for data,
  // and a 404 kept for a year would outlive the deploy that brings the tile back.
  test('map data: every shipped file is kept for a year, everything else is an uncached 404', async () => {
    for (const name of sample.files.keys()) {
      const { status, cache } = await get(DATA + name);
      assert.deepEqual({ status, cache }, { status: 200, cache: 'public, max-age=31536000, immutable' }, name);
    }
    for (const path of [`${DATA}road/1_1.bin`, `${DATA}nolayer/75_240.bin`, `${DATA}road`, DATA, '/map-corridors/course-data', '/map-corridors/course-data/2025-01-01-00000000/index.json']) {
      const { status, cache } = await get(path);
      assert.deepEqual({ status, cache }, { status: 404, cache: 'no-cache' }, path);
    }
  });
  test('an address that only begins like the map data is still a page of the app', async () => {
    assert.equal((await get('/map-corridors/course-data-help')).status, 200);
  });
  test('the rules still work with as many tiles as a whole country has', async () => {
    const country = sampleData({ tiles: 500 });
    const { server, baseUrl } = await serveWeb(writeBundle({}, country));
    const root = `${baseUrl}/map-corridors/course-data/${country.manifest.version}/lane/`;
    const answers = await Promise.all(['75_240', '109_253', '1_1'].map((tile) => fetch(`${root}${tile}.bin`)));
    server.close();
    assert.deepEqual(answers.map((a) => `${a.status} ${a.headers.get('cache-control')}`),
      ['200 public, max-age=31536000, immutable', '200 public, max-age=31536000, immutable', '404 no-cache']);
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

  test('a page instead of the map data, as before 2026-12-30, is reported', async () => {
    const problems = await problemsWith(writeBundle(), {
      rewrites: [{ source: '/map-corridors/!(assets)/**', destination: '/map-corridors/index.html' }],
      headers: [{ source: '**', headers: [{ key: 'Cache-Control', value: 'no-cache' }] }],
    });
    assert.equal(problems.filter((p) => /^missing \/map-corridors\/course-data\/.*status 200, expected 404/.test(p)).length, 2, problems.join('\n'));
  });

  test('the lists of the map data are asked for, the airfields only when the data have them (2026-12-31)', async () => {
    const asked = (data) => targetsFor(writeBundle({}, data)).filter(({ kind }) => kind === 'data').map(({ path }) => path.split('/').slice(4).join('/'));
    assert.deepEqual(asked(sample), ['index.json', 'airspace.json', 'airfields.json', 'lane/75_240.bin']);
    const older = new Map(sample.files);
    older.delete('airfields.json');
    assert.deepEqual(asked({ ...sample, files: older }), ['index.json', 'airspace.json', 'lane/75_240.bin']);
  });

  test('a tile is judged by its content', () => {
    const content = sample.files.get('road/75_240.bin');
    const target = { kind: 'data', path: 'tile', content };
    const answer = { status: 200, contentType: 'application/octet-stream', cacheControl: 'public, max-age=31536000, immutable', bytes: content };
    assert.deepEqual(judge(target, answer), []);
    assert.deepEqual(judge(target, { ...answer, bytes: gunzipSync(content) }), [], 'unpacked on the way');
    assert.deepEqual(judge(target, { ...answer, contentType: 'text/html; charset=utf-8', bytes: Buffer.from(HTML) }), ['a page instead of the data']);
    assert.deepEqual(judge(target, { ...answer, bytes: content.subarray(1) }), ['not the file that was built']);
    assert.deepEqual(judge(target, { ...answer, cacheControl: 'no-cache' }), ['cache-control "no-cache", expected immutable']);
  });

  test('a bundle without map data is an error, not a clean result', async () => {
    const dir = writeBundle();
    renameSync(join(dir, 'map-corridors/course-data'), `${dir}-data`);
    assert.deepEqual(courseDataFiles(dir), []);
    await assert.rejects(checkWebHosting('http://127.0.0.1:9', dir), /no map data/);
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
