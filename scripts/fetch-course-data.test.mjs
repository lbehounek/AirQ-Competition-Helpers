/**
 * Tests of the map data of course drawing on their way from the packer to a build:
 * archive, download, unpacking, manifest and the Vite plugin.
 *
 * Run: node --test scripts/*.test.mjs (also in .github/workflows/test.yml).
 * The downloads come from a server of this file on 127.0.0.1. The plugin runs in the real
 * Vite of map-corridors, so `pnpm install` in frontend/ is needed.
 */

import { after, before, describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, readFileSync, statSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { courseData } from '../frontend/map-corridors/courseDataPlugin.ts';
import { LAYERS } from '../frontend/shared-route-network/src/classes.ts';
import { sampleData, writeFiles } from './course-data.fixture.mjs';
import {
  archiveUrl, contentProblems, directoryProblems, fetchCourseData, INCOMPLETE_VERSION, missingParts, publishedManifest, readArchive, readManifest, sha256, shippedProblems, verdictOn, versionOf, writeArchive,
} from './fetch-course-data.mjs';
import { REPO_ROOT } from './hosting-config.mjs';

const newDir = () => mkdtempSync(join(tmpdir(), 'course-data-'));
const { manifest, archive, files } = sampleData();

/** The manifest an attacker or a mistake would need for `bytes` to pass the checksum. */
const manifestFor = (bytes, changes = {}) => {
  const sum = sha256(bytes);
  const version = versionOf(manifest.airspace, sum);
  return { ...manifest, sha256: sum, bytes: bytes.length, version, archive: `course-data-${version}.tar`, ...changes };
};

/** airspace.json of `from` with another border of the country, or with none. */
const withoutBorder = (from, covered) => Buffer.from(JSON.stringify({ ...JSON.parse(from.get('airspace.json')), covered }));

/** index.json of `from` that says another format of the tiles. */
const ofFormat = (from, format) => Buffer.from(JSON.stringify({ ...JSON.parse(from.get('index.json')), format }));

/** Unpack `bytes` from a local file into a new directory; returns the error or null, and what is on the disk. */
async function unpack(bytes, forManifest = manifestFor(bytes)) {
  const root = newDir();
  const dataDir = join(root, 'data');
  writeFileSync(join(root, 'archive.tar'), bytes);
  const error = await fetchCourseData({ manifest: forManifest, dataDir, archive: join(root, 'archive.tar') }).then(() => null, (e) => e);
  return { error, root, dataDir, left: existsSync(dataDir) ? readdirSync(dataDir) : [] };
}

describe('the archive', () => {
  test('the same files give the same bytes, whatever their order', () => {
    const reversed = new Map([...files].reverse());
    assert.equal(sha256(writeArchive(reversed)), manifest.sha256);
    assert.deepEqual(sampleData().manifest, manifest);
  });

  test('other content gives another version, also on the same day', () => {
    const other = sampleData({ tiles: 3 }).manifest;
    assert.equal(other.airspace, manifest.airspace);
    assert.notEqual(other.version, manifest.version);
  });

  test('it is an ordinary tar for everybody else', () => {
    const file = join(newDir(), 'a.tar');
    writeFileSync(file, archive);
    const { status, stdout, stderr } = spawnSync('tar', ['-tf', file], { encoding: 'utf8' });
    assert.equal(status, 0, stderr);
    assert.deepEqual(stdout.trim().split('\n').sort(), [...files.keys()].sort());
  });

  test('it carries both licences, the sources and their days', () => {
    const text = files.get('LICENCES.txt').toString();
    for (const part of ['OpenStreetMap contributors', 'ODbL', '2026-12-01', 'openaip.net', 'CC BY-NC 4.0', '2026-12-30', 'NOTAM']) assert.ok(text.includes(part), part);
  });

  describe('data the app could not use are not packed', () => {
    const cases = {
      'a tile missing': [(f) => f.delete('road/75_240.bin'), /road\/75_240\.bin: missing/],
      'a tile left over from an older build': [(f) => f.set('road/1_1.bin', Buffer.from('x')), /road\/1_1\.bin: not in index\.json/],
      'a tile of another size than the index says': [(f) => f.set('road/75_240.bin', Buffer.from('x')), /road\/75_240\.bin: size differs/],
      'a tile that cannot be read': [(f) => f.set('road/75_240.bin', Buffer.alloc(f.get('road/75_240.bin').length)), /road\/75_240\.bin cannot be read by the app/],
      'airspace without a single area': [(f) => f.set('airspace.json', Buffer.from('{"format":1,"data":"2026-12-30","areas":[]}')), /airspace\.json: missing or unusable/],
      'airspace without the border of the country': [(f) => f.set('airspace.json', withoutBorder(f)), /airspace\.json: no border of the country/],
      'a border that is not closed': [(f) => f.set('airspace.json', withoutBorder(f, [[15, 50], [16, 50], [16, 51], [15, 51]])), /airspace\.json: no border of the country/],
      'no airfields': [(f) => f.delete('airfields.json'), /airfields\.json: missing/],
      'a list without a single airfield': [(f) => f.set('airfields.json', Buffer.from('{"format":1,"data":"2026-12-01","airfields":[]}')), /airfields\.json: unusable/],
      'an airfield without a place': [(f) => f.set('airfields.json', Buffer.from('{"format":1,"data":"2026-12-01","airfields":[{"name":"X","kind":"strip"}]}')), /airfields\.json cannot be read by the app/],
      'airfields of another map than the network': [(f) => f.set('airfields.json', Buffer.from(f.get('airfields.json').toString().replace('2026-12-01', '2026-11-01'))), /of different days/],
      // 2027-01-01: the app reads format 2 only, and tiles of format 1 would be a map without roads.
      'tiles of the format before': [(f) => f.set('index.json', ofFormat(f, 1)), /index\.json: the tiles are of format 1, the app reads 2/],
      'an index without a format': [(f) => f.set('index.json', ofFormat(f, undefined)), /index\.json: missing or unusable/],
      'no index': [(f) => f.delete('index.json'), /index\.json: missing or unusable/],
      // The name before 2026-12-30. The app would find no such layer, and the bundle check refuses the path.
      'a layer by its old name': [(f) => {
        const index = JSON.parse(f.get('index.json'));
        index.layers.track = index.layers.lane;
        delete index.layers.lane;
        f.set('index.json', Buffer.from(JSON.stringify(index)));
        for (const name of [...f.keys()].filter((n) => n.startsWith('lane/'))) {
          f.set(name.replace('lane/', 'track/'), f.get(name));
          f.delete(name);
        }
      }, /layers .*track.*; the app knows .*lane/],
    };
    for (const [what, [change, expected]] of Object.entries(cases)) {
      test(what, () => assert.throws(() => sampleData({ change }), expected));
    }
  });
});

describe('unpacking', () => {
  // 2027-01-01: a build without the list of airfields went through without a word.
  describe('data without the airfields, without the border of the country or with tiles of the format before', () => {
    const older = new Map(files);
    older.set('index.json', ofFormat(files, 1));
    older.delete('airfields.json');
    older.set('airspace.json', withoutBorder(files));
    const all = [/^index\.json: the tiles are of format 1, the app reads 2/, /^airfields\.json: missing, so the map has no search of airfields/, /^airspace\.json: no border of the country/];

    test('are refused, and each fault is named', async () => {
      const bytes = writeArchive(older);
      const { error, left } = await unpack(bytes, manifestFor(bytes, { files: older.size }));
      assert.match(error.message, /index\.json: the tiles[^]*airfields\.json: missing[^]*airspace\.json: no border/);
      assert.deepEqual(left, []);
    });
    test('pass only as the one version published before, so that a branch can be tested', () => {
      assert.deepEqual(contentProblems(older, INCOMPLETE_VERSION), []);
      const problems = contentProblems(older, manifest.version);
      assert.equal(problems.length, 3);
      all.forEach((expected, i) => assert.match(problems[i], expected));
      // Nothing else is forgiven to that version.
      const broken = new Map(older);
      broken.delete('road/75_240.bin');
      assert.deepEqual(contentProblems(broken, INCOMPLETE_VERSION), ['road/75_240.bin: missing']);
    });
    test('are told about in every build and stop a release', () => {
      const missing = missingParts(older);
      const [build, release] = [false, true].map((isRelease) => verdictOn(missing, INCOMPLETE_VERSION, isRelease));
      assert.deepEqual([build.stops, release.stops], [false, true]);
      for (const { text } of [build, release]) assert.match(text, /incomplete:\n  index\.json[^]*\n  airfields\.json[^]*\n  airspace\.json[^]*SKILL\.md/);
      assert.match(release.text, /REFUSING TO RELEASE/);
      assert.equal(verdictOn(missingParts(files), manifest.version, true), null);
    });
  });

  test('a good archive is unpacked once and then only checked', async () => {
    const { error, root, dataDir, left } = await unpack(archive, manifest);
    assert.equal(error, null);
    assert.deepEqual(left, [manifest.version]);
    assert.deepEqual(directoryProblems(join(dataDir, manifest.version), manifest), []);
    unlinkSync(join(root, 'archive.tar'));
    const again = await fetchCourseData({ manifest, dataDir, archive: join(root, 'archive.tar') });
    assert.deepEqual(again, { dir: join(dataDir, manifest.version), alreadyHere: true });
  });

  test('a wrong checksum: nothing is unpacked', async () => {
    const changed = Buffer.from(archive);
    changed[600] ^= 1;
    const { error, left } = await unpack(changed, manifest);
    assert.match(error.message, /not the one the manifest names/);
    assert.deepEqual(left, []);
  });

  test('another number of files than the manifest says', async () => {
    const { error, left } = await unpack(archive, { ...manifest, files: manifest.files + 1 });
    assert.match(error.message, new RegExp(`holds ${manifest.files} files, the manifest says ${manifest.files + 1}`));
    assert.deepEqual(left, []);
  });

  test('an incomplete archive with a right checksum', async () => {
    const fewer = new Map(files);
    fewer.delete('water/75_240.bin');
    const { error, left } = await unpack(writeArchive(fewer));
    assert.match(error.message, /water\/75_240\.bin: missing/);
    assert.deepEqual(left, []);
  });

  // Each case has a RIGHT checksum: what is tested is that the content alone cannot do harm.
  describe('a hostile archive writes nothing', () => {
    /** The archive with `edit` applied to the header of its first file (LICENCES.txt), checksum of the header repaired. */
    const withHeader = (edit) => {
      const bytes = Buffer.from(archive);
      const header = bytes.subarray(0, 512);
      edit(header);
      header.fill(0x20, 148, 156);
      header.write(`${header.reduce((a, b) => a + b, 0).toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
      return bytes;
    };
    const named = (name) => withHeader((h) => { h.fill(0, 0, 100); h.write(name, 0, 'latin1'); });
    const typed = (type, link) => withHeader((h) => { h.write(type, 156, 'latin1'); h.write(link, 157, 'latin1'); });
    const sized = (octal) => withHeader((h) => h.write(octal, 124, 'latin1'));

    const cases = {
      'a path out of the directory': [named('../../outside.json'), /not a file of the map data/],
      'a path out of the directory from a layer': [named('road/../../outside.bin'), /not a file of the map data/],
      'an absolute path': [named('/tmp/outside.json'), /not a file of the map data/],
      'a path of Windows': [named('..\\..\\outside.json'), /not a file of the map data/],
      'a drive of Windows': [named('C:outside.json'), /not a file of the map data/],
      'a name with a line break': [named('index.json\n'), /not a file of the map data/],
      'a program': [named('road/run.sh'), /not a file of the map data/],
      'a path hidden in the prefix field': [withHeader((h) => h.write('../..', 345, 'latin1')), /header this project does not write/],
      'a symbolic link': [typed('2', '/etc/passwd'), /not a plain file/],
      'a hard link': [typed('1', '../../secret'), /not a plain file/],
      'a directory': [typed('5', ''), /not a plain file/],
      'a long name of GNU tar': [typed('L', ''), /not a plain file/],
      'the same file twice': [Buffer.concat([archive.subarray(0, 512 + Math.ceil(files.get('LICENCES.txt').length / 512) * 512), archive]), /twice/],
      'a size past the end': [sized('77777777777'), /ends inside/],
      'a size that is no number': [sized('-0000000001'), /header this project does not write/],
      'a binary size': [sized('\x80\0\0\0\0\0\0\0\0\0\x01'), /header this project does not write/],
      'a checksum of the header that is wrong': [(() => { const b = Buffer.from(archive); b.write('777777', 148); return b; })(), /header this project does not write/],
      'no end': [archive.subarray(0, archive.length - 1024), /ends too early/],
      'something behind its end': [Buffer.concat([archive, archive]), /goes on after its end/],
      'nothing at all': [Buffer.alloc(1024), /index\.json: missing/],
      'a web page': [Buffer.from('<!doctype html>'.repeat(100)), /not a file of the map data/],
    };
    for (const [what, [bytes, expected]] of Object.entries(cases)) {
      test(what, async () => {
        const { error, root, left } = await unpack(bytes);
        assert.match(error?.message ?? 'no error', expected);
        assert.equal(error.constructor.name, 'CourseDataProblem', 'a message for a person, not a crash');
        assert.deepEqual(left, []);
        assert.deepEqual(readdirSync(root).filter((name) => name !== 'data'), ['archive.tar']);
      });
    }
  });

  describe('a damaged version on the disk is replaced', () => {
    const damages = {
      'a file missing': (dir) => unlinkSync(join(dir, 'road/75_240.bin')),
      'a file changed without a change of its size': (dir) => {
        const bytes = readFileSync(join(dir, 'road/75_240.bin'));
        bytes[bytes.length - 1] ^= 1;
        writeFileSync(join(dir, 'road/75_240.bin'), bytes);
      },
      'a file more': (dir) => writeFileSync(join(dir, 'notes.txt'), ''),
      'a link in place of a file': (dir) => {
        unlinkSync(join(dir, 'index.json'));
        symlinkSync(join(REPO_ROOT, 'firebase.json'), join(dir, 'index.json'));
      },
    };
    for (const [what, damage] of Object.entries(damages)) {
      test(what, async () => {
        const { root, dataDir } = await unpack(archive, manifest);
        const dir = join(dataDir, manifest.version);
        damage(dir);
        assert.notDeepEqual(directoryProblems(dir, manifest), []);
        const again = await fetchCourseData({ manifest, dataDir, archive: join(root, 'archive.tar') });
        assert.equal(again.alreadyHere, false);
        assert.deepEqual(directoryProblems(dir, manifest), []);
        assert.deepEqual(readdirSync(dataDir), [manifest.version]);
      });
    }
  });

  test('builds at the same time all end with the whole data and leave nothing behind', async () => {
    // Larger, so that they really meet, and once with a damaged version in the way.
    const big = sampleData({ tiles: 200 });
    const root = newDir();
    const dataDir = join(root, 'data');
    writeFileSync(join(root, 'archive.tar'), big.archive);
    writeFiles(join(dataDir, big.manifest.version), new Map([['index.json', Buffer.from('{}')]]));
    const program = `
      import { fetchCourseData } from ${JSON.stringify(pathToFileURL(join(REPO_ROOT, 'scripts/fetch-course-data.mjs')).href)};
      await fetchCourseData(${JSON.stringify({ manifest: big.manifest, dataDir, archive: join(root, 'archive.tar') })});`;
    const run = promisify(execFile);
    await Promise.all(Array.from({ length: 5 }, () => run(process.execPath, ['--input-type=module', '-e', program])));
    assert.deepEqual(directoryProblems(join(dataDir, big.manifest.version), big.manifest), []);
    assert.deepEqual(readdirSync(dataDir), [big.manifest.version]);
  });
});

describe('the download', () => {
  let server, answers, asked;
  before(async () => {
    server = createServer((request, response) => {
      asked += 1;
      answers[Math.min(asked, answers.length) - 1](response);
    });
    await new Promise((done) => server.listen(0, '127.0.0.1', done));
  });
  after(() => server.close());

  /** Fetch from a server that gives `replies` in turn, the last one for ever. */
  const get = async (...replies) => {
    answers = replies;
    asked = 0;
    const dataDir = join(newDir(), 'data');
    const url = `http://127.0.0.1:${server.address().port}/archive.tar`;
    const error = await fetchCourseData({ manifest, dataDir, url, pause: 1 }).then(() => null, (e) => e);
    return { error, asked, left: existsSync(dataDir) ? readdirSync(dataDir) : [] };
  };
  const whole = (response) => response.end(archive);
  const status = (code) => (response) => { response.statusCode = code; response.end('<html>'); };
  const half = (response) => {
    response.writeHead(200, { 'content-length': archive.length });
    response.write(archive.subarray(0, 700), () => response.destroy());
  };
  /** Ends in order, only too early: nothing but the length in the manifest shows it. */
  const short = (response) => response.end(archive.subarray(0, 700));

  test('a good answer', async () => {
    assert.deepEqual(await get(whole), { error: null, asked: 1, left: [manifest.version] });
  });
  test('trouble that passes is tried again', async () => {
    assert.deepEqual(await get(status(503), half, whole), { error: null, asked: 3, left: [manifest.version] });
  });
  for (const [what, reply] of Object.entries({ 'a cut connection': half, 'an answer that is too short': short, 'a server in trouble': status(500) })) {
    test(`${what} every time ends with a message and an empty disk`, async () => {
      const { error, asked: attempts, left } = await get(reply);
      assert.match(error.message, /could not be downloaded \(3 attempts\)/);
      assert.equal(attempts, 3);
      assert.deepEqual(left, []);
    });
  }
  test('the last failure is named', async () => {
    assert.match((await get(status(500))).error.message, /: HTTP 500\n/);
  });
  test('a build that finds the work done by a faster one leaves it alone', async () => {
    // Taking the good directory away and putting an equal one there would be a moment
    // without data for the faster build, which may be copying them just then.
    const dataDir = join(newDir(), 'data');
    let faster;
    const slowly = async () => {
      await fetchCourseData({ manifest, dataDir, request: async () => new Response(archive) });
      faster = statSync(join(dataDir, manifest.version)).ino;
      return new Response(archive);
    };
    await fetchCourseData({ manifest, dataDir, request: slowly });
    assert.equal(statSync(join(dataDir, manifest.version)).ino, faster);
    assert.deepEqual(readdirSync(dataDir), [manifest.version]);
  });
  test('an archive that was not uploaded is said at once, with the way out', async () => {
    const { error, asked: attempts } = await get(status(404));
    assert.match(error.message, /not on GitHub[^]*uploaded before the manifest/);
    assert.equal(attempts, 1);
  });
  test('an answer that goes on for ever is cut at the size of the manifest', async () => {
    let sent = 0;
    const endless = (response) => {
      const more = () => {
        // It does end, so that a broken guard fails the test instead of filling the memory.
        if (sent > 100_000_000) { response.end(); return; }
        while (sent <= 100_000_000 && !response.destroyed && response.write(Buffer.alloc(65536))) sent += 65536;
        if (!response.destroyed) setImmediate(more);
      };
      more();
    };
    const { error, asked: attempts, left } = await get(endless);
    assert.match(error.message, /larger than the/);
    assert.equal(attempts, 1);
    assert.ok(sent < 50_000_000, `${sent} bytes were taken`);
    assert.deepEqual(left, []);
  });
  test('the address is the release named like the version', () => {
    assert.equal(archiveUrl(manifest),
      `https://github.com/lbehounek/AirQ-Competition-Helpers/releases/download/course-data-${manifest.version}/course-data-${manifest.version}.tar`);
  });
});

describe('the manifest', () => {
  const read = (value) => {
    const file = join(newDir(), 'course-data.json');
    writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
    return readManifest(file);
  };

  test('the committed one is good, or says that nothing has been published', () => {
    assert.doesNotThrow(() => readManifest());
  });
  test('what the packer makes is accepted', () => assert.deepEqual(read(manifest), manifest));
  test('before the first data a build stops with a message a person understands', () => {
    assert.equal(read({ version: null }), null);
    assert.throws(() => publishedManifest(null), /cannot be built: the map data of course drawing have not been published yet[^]*SKILL\.md/);
  });

  const changes = {
    'a version that is a path': { version: '../../..' },
    'an archive that is a path': { archive: '../x.tar' },
    'a version of other content': { version: `${manifest.airspace}-00000000` },
    'a changed day': { airspace: '2027-01-01' },
    'no checksum': { sha256: undefined },
    'a size without limits': { bytes: 1e12 },
    'no number of files': { files: 0 },
  };
  for (const [what, change] of Object.entries(changes)) {
    test(`${what} is refused`, () => assert.throws(() => read({ ...manifest, ...change }), /is damaged/));
  }
  test('broken JSON is refused', () => assert.throws(() => read('{'), /cannot be read/));
});

describe('the Vite plugin', () => {
  let vite, app, dataDir;
  const old = sampleData({ airspace: '2026-06-01' });
  const plugin = (options = {}) => courseData({ manifest, dataDir, ...options });

  before(async () => {
    const require = createRequire(join(REPO_ROOT, 'frontend/map-corridors/package.json'));
    vite = await import(pathToFileURL(require.resolve('vite')).href);
    app = newDir();
    writeFileSync(join(app, 'index.html'), '<!doctype html><div id="root"></div><script type="module" src="./main.js"></script>');
    writeFileSync(join(app, 'main.js'), 'document.title = import.meta.env.COURSE_DATA_URL + "|" + import.meta.env.COURSE_DATA_VERSION');
    dataDir = newDir();
    writeFiles(join(dataDir, manifest.version), files);
    writeFiles(join(dataDir, old.manifest.version), old.files); // left by an earlier build
  });

  const options = (base, changes) => ({ root: app, base, configFile: false, logLevel: 'silent', plugins: [plugin(changes)] });
  /** Build the little app; returns its output directory. */
  const build = async (base = '/map-corridors/', changes = {}) => {
    const outDir = newDir();
    await vite.build({ ...options(base, changes), build: { outDir } });
    return outDir;
  };
  const scriptOf = (outDir) => readFileSync(join(outDir, 'assets', readdirSync(join(outDir, 'assets')).find((f) => f.endsWith('.js'))), 'utf8');

  test('a build has the one version of the manifest, whole, and its address', async () => {
    const outDir = await build();
    assert.deepEqual(readdirSync(join(outDir, 'course-data')), [manifest.version]);
    assert.deepEqual(shippedProblems(join(outDir, 'course-data'), manifest), []);
    assert.ok(scriptOf(outDir).includes(`/map-corridors/course-data/${manifest.version}`));
  });
  test('the Windows build asks beside its own page', async () => {
    assert.match(scriptOf(await build('./')), new RegExp(`["'\`]\\./course-data/${manifest.version}`));
  });
  test('a build without data stops', async () => {
    await assert.rejects(build('/', { dataDir: newDir() }), /cannot be shipped \(missing\)\. Run: node scripts\/fetch-course-data\.mjs/);
    await assert.rejects(build('/', { manifest: null }), /have not been published yet/);
  });
  test('a build with a damaged tile stops', async () => {
    const damaged = newDir();
    cpSync(join(dataDir, manifest.version), join(damaged, manifest.version), { recursive: true });
    writeFileSync(join(damaged, manifest.version, 'road/75_240.bin'), 'x');
    await assert.rejects(build('/', { dataDir: damaged }), /road\/75_240\.bin: size differs/);
  });

  /** What a server answers for some paths, asked without the normalising a browser does. */
  const ask = (port, path) => new Promise((done, failed) => {
    import('node:http').then(({ get }) => get({ host: '127.0.0.1', port, path }, (response) => {
      const chunks = [];
      response.on('data', (chunk) => chunks.push(chunk));
      response.on('end', () => done({ status: response.statusCode, type: response.headers['content-type'], body: Buffer.concat(chunks) }));
    }).on('error', failed));
  });
  const checkServer = async (port, prefix) => {
    const folder = `${prefix}course-data/`;
    const tile = await ask(port, `${folder}${manifest.version}/road/75_240.bin?x=1`);
    assert.equal(tile.status, 200);
    assert.ok(tile.body.equals(files.get('road/75_240.bin')));
    const missing = [
      `${manifest.version}/road/1_1.bin`, `${old.manifest.version}/index.json`, `${manifest.version}`, '',
      `${manifest.version}/../../../../../../../../etc/passwd`, `${manifest.version}/%2e%2e/%2e%2e/package.json`, `${manifest.version}/road/../index.json`,
    ];
    for (const path of missing) {
      const { status, body } = await ask(port, folder + path);
      assert.equal(status, 404, path);
      assert.equal(body.toString(), 'Not Found', path);
    }
  };

  for (const [base, prefix] of [['/map-corridors/', '/map-corridors/'], ['./', '/']]) {
    test(`the dev server serves them, with a real 404 for the rest (base ${base})`, async () => {
      const server = await vite.createServer({ ...options(base), server: { host: '127.0.0.1', port: 0, ws: false } });
      try {
        await server.listen();
        await checkServer(server.httpServer.address().port, prefix);
      } finally {
        await server.close();
      }
    });
    test(`so does the preview of a build (base ${base})`, async () => {
      const outDir = await build(base);
      const server = await vite.preview({ ...options(base, { dataDir: newDir() }), build: { outDir }, preview: { host: '127.0.0.1', port: 0 } });
      try {
        await checkServer(server.httpServer.address().port, prefix);
      } finally {
        await server.close();
      }
    });
  }

  test('the dev server starts without the data and says how to get them', async () => {
    const said = [];
    const logger = vite.createLogger('silent');
    logger.warnOnce = (text) => said.push(text);
    const server = await vite.createServer({ ...options('/', { manifest: null, dataDir: newDir() }), customLogger: logger, server: { host: '127.0.0.1', port: 0, ws: false } });
    try {
      await server.listen();
      assert.equal((await ask(server.httpServer.address().port, '/course-data/unpublished/index.json')).status, 404);
      assert.match(said.join('\n'), /node scripts\/fetch-course-data\.mjs/);
    } finally {
      await server.close();
    }
  });
});

describe('no build can forget the data', () => {
  test('the build script of map-corridors gets them first, and Vite has the plugin', () => {
    const { scripts } = JSON.parse(readFileSync(join(REPO_ROOT, 'frontend/map-corridors/package.json'), 'utf8'));
    assert.match(scripts.build, /^node \.\.\/\.\.\/scripts\/fetch-course-data\.mjs && .*vite build$/);
    assert.match(readFileSync(join(REPO_ROOT, 'frontend/map-corridors/vite.config.ts'), 'utf8'), /plugins: \[.*\bcourseData\(\)/);
  });
  test('git does not take the unpacked data', () => {
    const { status } = spawnSync('git', ['check-ignore', '-q', 'frontend/map-corridors/.course-data/x/index.json'], { cwd: REPO_ROOT });
    assert.equal(status, 0);
  });
  // The packer compares the layers of real data; this finds a difference before the hours of a build.
  test('the program that makes the tiles uses the layers of the app', () => {
    const program = readFileSync(join(REPO_ROOT, 'scripts/route-network/build_network.py'), 'utf8');
    const [, layers] = /^LAYERS = \{\n([^]*?)^\}/m.exec(program);
    assert.deepEqual([...layers.matchAll(/^ {4}'(\w+)':/gm)].map((m) => m[1]).sort(), [...LAYERS].sort());
  });
});

test('a directory in a build is compared with the manifest', () => {
  const dir = newDir();
  assert.deepEqual(shippedProblems(join(dir, 'none'), manifest), ['no map data for course drawing']);
  writeFiles(join(dir, manifest.version), files);
  assert.deepEqual(shippedProblems(dir, manifest), []);
  assert.ok(statSync(join(dir, manifest.version)).isDirectory());
  const newer = sampleData({ airspace: '2027-01-01' }).manifest;
  assert.match(shippedProblems(dir, newer).join('\n'), /another version than 2027-01-01[^]*missing/);
});

test('reading an archive gives back what was written', () => {
  assert.deepEqual([...readArchive(writeArchive(files))].map(([name, bytes]) => [name, sha256(bytes)]),
    [...files].map(([name, bytes]) => [name, sha256(bytes)]).sort(([a], [b]) => (a < b ? -1 : 1)));
});
