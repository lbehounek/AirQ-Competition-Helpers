#!/usr/bin/env node
/**
 * Get the map data of course drawing, which are too large for git, and check them.
 *
 *   node scripts/fetch-course-data.mjs                    download and unpack, unless already here
 *   node scripts/fetch-course-data.mjs --archive <file>   the same from a file on this disk
 *   node scripts/fetch-course-data.mjs --check <dir>      is <dir> a course-data directory ready to ship?
 *   node scripts/fetch-course-data.mjs --release          the first form, and stop unless they are good enough for users
 *
 * Git holds only the manifest, frontend/map-corridors/course-data.json: the version and
 * the sha256 of one archive, an asset of a GitHub Release. The first form is a part of the
 * `build` script of map-corridors, so the web, the Windows app and the browser tests all
 * get the data without a step of their own, and a build without them fails. How the data
 * are made and published: .claude/skills/course-data/SKILL.md.
 *
 * The archive counts as untrusted until its sha256 matches. Even then only files whose
 * names are on a short list of shapes are written, so no archive can reach outside its
 * directory or bring a link. It is a plain uncompressed tar, because the tiles are packed
 * already: nothing can blow up while unpacking, and the same files always give the same
 * bytes, whatever compression library made them. That also gives the strictest check of a
 * directory there can be: pack it again and compare the sha256.
 *
 * Standard library only: this runs in every build, before anything else.
 */

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { pathToFileURL } from 'node:url';

import { REPO_ROOT } from './hosting-config.mjs';

export const MANIFEST_FILE = join(REPO_ROOT, 'frontend/map-corridors/course-data.json');
/** One directory per version, ignored by git. Old versions stay; no build ships them. */
export const DATA_DIR = join(REPO_ROOT, 'frontend/map-corridors/.course-data');
const RELEASES = 'https://github.com/lbehounek/AirQ-Competition-Helpers/releases/download';

/** Far above the real size. The archive is held in memory, so the manifest must not ask for anything. */
const MAX_BYTES = 200_000_000;
const MAX_FILES = 20_000;
const DOWNLOAD_MS = 5 * 60_000;
const ATTEMPTS = 3;

/** Every name a file of the data can have; nothing else is ever written or served. */
const FILE_NAME = /^(?:index\.json|airspace\.json|airfields\.json|LICENCES\.txt|[a-z]{1,20}\/\d{1,6}_\d{1,6}\.bin)$/;
export const isDataFile = (name) => FILE_NAME.test(name);

/**
 * The one published version that is not enough for the app of this commit: its tiles are of
 * format 1, without the numbers of roads, and the app reads format 2 only. It is enough to
 * build and test a branch, or nothing could be tested before newer data are uploaded; a
 * release refuses it, see `--release`. Its sha256 is in the manifest, so no other data can
 * pass for it. Remove this when the manifest names a later version.
 */
export const INCOMPLETE_VERSION = '2026-12-30-f3c46099';
/** `format` of `index.json`: that of the tiles, described in route-network/build_network.py. */
export const NETWORK_FORMAT = 2;

/** A problem whose message is all a person needs; it is shown without a stack. */
export class CourseDataProblem extends Error {}
/** A failure that may be gone at the next attempt. */
class Passing extends Error {}

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

// ---------------------------------------------------------------------------
// Manifest
// ---------------------------------------------------------------------------

/**
 * The version of an archive: the day of its newer source and the start of its sha256.
 * Files under a version are cached for a year, so one name must never mean two contents.
 */
export const versionOf = (day, sum) => `${day}-${sum.slice(0, 8)}`;
export const archiveName = (version) => `course-data-${version}.tar`;
/** The tag of the release has the name of the archive, so that a person finds one by the other. */
export const archiveUrl = ({ version, archive }) => `${RELEASES}/course-data-${version}/${archive}`;

/** What is wrong with a manifest, as a text, or null. */
function manifestFault(manifest) {
  const day = /^\d{4}-\d{2}-\d{2}$/;
  const whole = (value, most) => Number.isInteger(value) && value > 0 && value <= most;
  if (typeof manifest !== 'object' || manifest === null) return 'it is not an object';
  if (!/^[0-9a-f]{64}$/.test(manifest.sha256)) return 'sha256';
  if (!day.test(manifest.network)) return 'network (day of the map data)';
  if (!day.test(manifest.airspace)) return 'airspace (day of the airspace)';
  const newer = manifest.network > manifest.airspace ? manifest.network : manifest.airspace;
  if (manifest.version !== versionOf(newer, manifest.sha256)) return 'version does not belong to the days and the sha256';
  if (manifest.archive !== archiveName(manifest.version)) return 'archive does not belong to the version';
  if (!whole(manifest.bytes, MAX_BYTES)) return 'bytes';
  if (!whole(manifest.files, MAX_FILES)) return 'files';
  return null;
}

/**
 * The manifest, checked, because its version becomes a path and an address. Returns null
 * while no data have been published (`"version": null`), throws when it is damaged.
 */
export function readManifest(file = MANIFEST_FILE) {
  let manifest;
  try {
    manifest = JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new CourseDataProblem(`The list of map data ${file} cannot be read: ${error.message}`);
  }
  if (manifest?.version === null) return null;
  const fault = manifestFault(manifest);
  if (fault) throw new CourseDataProblem(`The list of map data ${file} is damaged: ${fault}. It is made by scripts/route-network/pack_archive.mjs, not by hand.`);
  return manifest;
}

/** The manifest for something that needs the data, so none is an error with the way out. */
export function publishedManifest(manifest = readManifest()) {
  if (manifest) return manifest;
  throw new CourseDataProblem(
    'The app cannot be built: the map data of course drawing have not been published yet.\n'
    + 'frontend/map-corridors/course-data.json names no version. How to make and publish\n'
    + 'the data is in .claude/skills/course-data/SKILL.md.');
}

// ---------------------------------------------------------------------------
// Archive
// ---------------------------------------------------------------------------

const BLOCK = 512;
const padding = (size) => (BLOCK - (size % BLOCK)) % BLOCK;

/**
 * The tar header of one plain file (ustar). Everything but the name and the size is the
 * same for every file and every machine: no time, no owner.
 */
function tarHeader(name, size) {
  const header = Buffer.alloc(BLOCK);
  header.write(name, 0, 100, 'latin1');
  header.write('0000644\0' + '0000000\0' + '0000000\0', 100, 'latin1'); // mode, user, group
  header.write(`${size.toString(8).padStart(11, '0')}\0${'0'.repeat(11)}\0`, 124, 'latin1'); // size, time
  header.write(' '.repeat(8), 148, 'latin1'); // the checksum counts itself as spaces
  header.write('0', 156, 'latin1'); // a plain file
  header.write('ustar\x0000', 257, 'latin1');
  const sum = header.reduce((total, byte) => total + byte, 0);
  header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'latin1');
  return header;
}

/** Files (a Map of name to content) as one archive. The same files always give the same bytes. */
export function writeArchive(files) {
  const parts = [...files.keys()].sort().flatMap((name) => {
    if (!isDataFile(name)) throw new CourseDataProblem(`${JSON.stringify(name)} is not a file of the map data`);
    const content = files.get(name);
    return [tarHeader(name, content.length), content, Buffer.alloc(padding(content.length))];
  });
  return Buffer.concat([...parts, Buffer.alloc(2 * BLOCK)]);
}

/**
 * The files of an archive as a Map of name to content. Accepts only what `writeArchive`
 * writes: a name of a known shape, once, and a header that is byte for byte ours. That
 * leaves no room for links, devices, absolute paths, "..", long-name tricks or sizes
 * reaching past the end.
 */
export function readArchive(archive) {
  const files = new Map();
  let at = 0;
  for (;;) {
    if (at + BLOCK > archive.length) throw new CourseDataProblem('The archive ends too early');
    const header = archive.subarray(at, at + BLOCK);
    if (header.every((byte) => byte === 0)) break;
    const name = header.toString('latin1', 0, 100).replace(/\0.*$/s, '');
    const shown = JSON.stringify(name);
    if (!isDataFile(name)) throw new CourseDataProblem(`The archive holds ${shown}, which is not a file of the map data`);
    if (files.has(name)) throw new CourseDataProblem(`The archive holds ${shown} twice`);
    if (header[156] !== 0x30) throw new CourseDataProblem(`${shown} in the archive is not a plain file`);
    const digits = header.toString('latin1', 124, 135);
    const size = /^[0-7]{11}$/.test(digits) ? parseInt(digits, 8) : NaN;
    if (!header.equals(tarHeader(name, size || 0))) throw new CourseDataProblem(`${shown} in the archive has a header this project does not write`);
    const start = at + BLOCK;
    if (start + size > archive.length) throw new CourseDataProblem(`The archive ends inside ${shown}`);
    files.set(name, archive.subarray(start, start + size));
    if (files.size > MAX_FILES) throw new CourseDataProblem(`The archive holds more than ${MAX_FILES} files`);
    at = start + size + padding(size);
  }
  if (archive.length !== at + 2 * BLOCK || !archive.subarray(at).every((byte) => byte === 0)) {
    throw new CourseDataProblem('The archive goes on after its end');
  }
  return files;
}

// ---------------------------------------------------------------------------
// Checks of a set of files and of a directory
// ---------------------------------------------------------------------------

/** Parse a JSON file of the data; null when it is missing or is not an object. */
function jsonOf(files, name) {
  try {
    const value = JSON.parse(files.get(name).toString('utf8'));
    return typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
}

/**
 * What the app can do without, but its users cannot (empty = nothing is missing). It only
 * says "not loaded" or "we do not know", and nobody would notice that in a build. So it is
 * with tiles of another format: they count as damaged, and everything else works.
 */
export function missingParts(files) {
  const covered = jsonOf(files, 'airspace.json')?.covered;
  const isRing = Array.isArray(covered) && covered.length > 3 && JSON.stringify(covered[0]) === JSON.stringify(covered.at(-1));
  const format = jsonOf(files, 'index.json')?.format;
  return [
    ...(format === NETWORK_FORMAT ? [] : [`index.json: the tiles are of format ${format}, the app reads ${NETWORK_FORMAT}, so nothing could be drawn along a road or a river (build_network.py)`]),
    ...(files.has('airfields.json') ? [] : ['airfields.json: missing, so the map has no search of airfields (build_airfields.py)']),
    ...(isRing ? [] : ['airspace.json: no border of the country ("covered"), so the app cannot say where its airspace ends (build_outline.py)']),
  ];
}

/**
 * What is missing, left over or unusable in a set of files (empty = complete). What has
 * to be there is said by `index.json`, the same list the app asks by. `version` is the one
 * the files are said to be, see `INCOMPLETE_VERSION`.
 */
export function contentProblems(files, version = null) {
  const index = jsonOf(files, 'index.json');
  const layers = index?.layers;
  if (!(index?.format >= 1) || typeof layers !== 'object' || layers === null) return ['index.json: missing or unusable'];
  const tiles = Object.entries(layers).flatMap(([layer, sizes]) =>
    Object.entries(sizes ?? {}).map(([tile, size]) => [`${layer}/${tile}.bin`, size]));
  const expected = new Set(['index.json', 'airspace.json', 'LICENCES.txt', ...tiles.map(([name]) => name)]);
  const airfields = files.has('airfields.json') ? jsonOf(files, 'airfields.json') : null;
  if (files.has('airfields.json')) expected.add('airfields.json');
  const airspace = jsonOf(files, 'airspace.json');
  return [
    ...(tiles.length ? [] : ['index.json: lists no tiles']),
    // An empty list would look exactly like a country without any airspace.
    ...(airspace?.format === 1 && Array.isArray(airspace.areas) && airspace.areas.length ? [] : ['airspace.json: missing or unusable']),
    ...(!files.has('airfields.json') || (airfields?.format === 1 && Array.isArray(airfields.airfields) && airfields.airfields.length) ? [] : ['airfields.json: unusable']),
    ...(version === INCOMPLETE_VERSION ? [] : missingParts(files)),
    ...(files.get('LICENCES.txt')?.length ? [] : ['LICENCES.txt: missing']),
    ...tiles.filter(([name]) => !files.has(name)).map(([name]) => `${name}: missing`),
    ...tiles.filter(([name, size]) => files.has(name) && files.get(name).length !== size).map(([name]) => `${name}: size differs from index.json`),
    ...[...files.keys()].filter((name) => !expected.has(name)).map((name) => `${name}: not in index.json`),
  ];
}

/** The files of a data directory as `readArchive` gives them. A link or a foreign file throws. */
export function readDirectory(dir) {
  const files = new Map();
  const walk = (current) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      const name = relative(dir, path).replaceAll('\\', '/');
      if (entry.isDirectory() && current === dir) walk(path);
      else if (entry.isFile() && isDataFile(name)) files.set(name, readFileSync(path));
      else throw new CourseDataProblem(`${name}: does not belong to the map data`);
    }
  };
  walk(dir);
  return files;
}

/** Whether a directory holds exactly the version of the manifest; a list of problems (empty = yes). */
export function directoryProblems(dir, manifest) {
  if (!existsSync(dir)) return ['missing'];
  let files;
  try {
    files = readDirectory(dir);
  } catch (error) {
    return [error.message];
  }
  const problems = contentProblems(files, manifest.version);
  if (problems.length) return problems;
  if (files.size !== manifest.files) return [`holds ${files.size} files, the manifest says ${manifest.files}`];
  return sha256(writeArchive(files)) === manifest.sha256 ? [] : ['content differs from the published data'];
}

/**
 * Problems of a `course-data` directory inside a finished build: the version of the
 * manifest has to be there, whole, and alone. An old one next to it would only cost
 * space and transfer, and nobody would notice.
 */
export function shippedProblems(courseDataDir, manifest) {
  if (!existsSync(courseDataDir)) return ['no map data for course drawing'];
  const versions = readdirSync(courseDataDir);
  return [
    ...versions.filter((name) => name !== manifest.version).map((name) => `${name}: another version than ${manifest.version}`),
    ...directoryProblems(join(courseDataDir, manifest.version), manifest).map((problem) => `${manifest.version}: ${problem}`),
  ];
}

// ---------------------------------------------------------------------------
// Download and unpacking
// ---------------------------------------------------------------------------

/** One attempt to download exactly `bytes` bytes. Throws `Passing` when another may help. */
async function downloadOnce(url, bytes, request) {
  const chunks = [];
  let size = 0;
  try {
    const response = await request(url, { signal: AbortSignal.timeout(DOWNLOAD_MS) });
    if (response.status === 404) {
      throw new CourseDataProblem(`The archive of the map data is not on GitHub: ${url}\nIt has to be uploaded before the manifest that names it is used, see .claude/skills/course-data/SKILL.md.`);
    }
    if (!response.ok) throw new Passing(`HTTP ${response.status}`);
    for await (const chunk of response.body) {
      size += chunk.length;
      // Stops at once: a wrong address can go on sending for ever.
      if (size > bytes) throw new CourseDataProblem(`The archive is larger than the ${bytes} bytes the manifest says: ${url}`);
      chunks.push(chunk);
    }
  } catch (error) {
    if (error instanceof CourseDataProblem) throw error;
    throw new Passing(error.cause?.message ?? error.message);
  }
  if (size < bytes) throw new Passing(`the connection ended after ${size} of ${bytes} bytes`);
  return Buffer.concat(chunks);
}

/** Download the archive into memory, so that a broken download leaves nothing on the disk. */
async function download(url, bytes, { request, pause }) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await downloadOnce(url, bytes, request);
    } catch (error) {
      if (!(error instanceof Passing)) throw error;
      if (attempt === ATTEMPTS) throw new CourseDataProblem(`The map data could not be downloaded (${ATTEMPTS} attempts): ${error.message}\n${url}`);
      await sleep(pause * attempt);
    }
  }
}

/**
 * Give a finished directory its final name. The rename is the only moment the data
 * appear, so nobody ever sees a half of them, and of two builds at once the second finds
 * the work done. A damaged directory in the way is moved to `aside` first.
 */
async function moveInPlace(ready, target, aside, manifest) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      renameSync(ready, target);
      return;
    } catch (error) {
      if (existsSync(target)) {
        if (directoryProblems(target, manifest).length === 0) return; // another build was faster
        // Another build may be moving the same one away, then there is nothing left to move.
        try { renameSync(target, join(aside, `old-${attempt}`)); } catch { /* the next attempt decides */ }
      }
      // Windows refuses a rename while an antivirus still reads the new files.
      if (attempt === 10) throw new CourseDataProblem(`The map data could not be stored in ${target}: ${error.message}`);
      await sleep(100 * attempt);
    }
  }
}

/**
 * Make sure the version of the manifest is unpacked in `dataDir`, whole and checked.
 * Returns its directory and whether it was there already. Throws a `CourseDataProblem` otherwise. `archive`
 * is a file to use instead of the download; it goes through the same checks.
 */
export async function fetchCourseData({
  manifest = publishedManifest(), dataDir = DATA_DIR, archive = null, url = archiveUrl(manifest), request = fetch, pause = 1000,
} = {}) {
  const target = join(dataDir, manifest.version);
  if (directoryProblems(target, manifest).length === 0) return { dir: target, alreadyHere: true };

  const content = archive ? readFileSync(archive) : await download(url, manifest.bytes, { request, pause });
  const sum = sha256(content);
  if (sum !== manifest.sha256) {
    throw new CourseDataProblem(`The archive of the map data is not the one the manifest names, nothing was unpacked.\nexpected sha256 ${manifest.sha256}\n     got sha256 ${sum}\n${archive ?? url}`);
  }
  const files = readArchive(content);
  mkdirSync(dataDir, { recursive: true });
  const work = mkdtempSync(join(dataDir, '.unpacking-'));
  try {
    const ready = join(work, 'ready');
    mkdirSync(ready);
    for (const [name, bytes] of files) {
      mkdirSync(dirname(join(ready, name)), { recursive: true });
      writeFileSync(join(ready, name), bytes, { flag: 'wx' });
    }
    // Read back from the disk, with the same check every later build uses.
    const problems = directoryProblems(ready, manifest);
    if (problems.length) throw new CourseDataProblem(`The archive of the map data is not usable:\n  ${problems.slice(0, 10).join('\n  ')}`);
    await moveInPlace(ready, target, work, manifest);
  } finally {
    // Only the directory made above. A leftover is ugly, not wrong, so it stops nothing.
    try { rmSync(work, { recursive: true, force: true, maxRetries: 5 }); } catch { /* see above */ }
  }
  return { dir: target, alreadyHere: false };
}

/** The command line; returns the exit code. */
async function main([option, path, ...rest]) {
  const wantsPath = ['--archive', '--check'].includes(option);
  if (rest.length || Boolean(path) !== wantsPath || !(wantsPath || [undefined, '--release'].includes(option))) {
    console.error('usage: fetch-course-data.mjs [--archive <file> | --check <course-data directory> | --release]');
    return 2;
  }
  const manifest = publishedManifest();
  if (option === '--check') {
    const problems = shippedProblems(resolve(path), manifest);
    problems.slice(0, 20).forEach((problem) => console.error(`FAIL ${problem}`));
    if (problems.length === 0) console.log(`PASS map data ${manifest.version}, ${manifest.files} files`);
    return problems.length ? 1 : 0;
  }
  const { dir, alreadyHere } = await fetchCourseData({ manifest, archive: path ?? null });
  console.log(`Map data ${manifest.version} ${alreadyHere ? 'are already in' : 'unpacked into'} ${dir}`);
  const verdict = verdictOn(missingParts(readDirectory(dir)), manifest.version, option === '--release');
  if (verdict) (verdict.stops ? console.error : console.warn)(verdict.text);
  return verdict?.stops ? 1 : 0;
}

/** What to say about data with parts missing, and whether that stops the work; null when nothing is missing. */
export function verdictOn(missing, version, isRelease) {
  if (!missing.length) return null;
  const end = isRelease
    ? 'REFUSING TO RELEASE. Publish newer data first: .claude/skills/course-data/SKILL.md.'
    : 'Enough to build and test a branch. A release refuses them: .claude/skills/course-data/SKILL.md.';
  return { stops: isRelease, text: `\nThe map data ${version} are incomplete:\n  ${missing.join('\n  ')}\n${end}\n` };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  try {
    process.exitCode = await main(process.argv.slice(2));
  } catch (error) {
    // A known problem is told in words; anything else is a defect and keeps its stack.
    console.error(error instanceof CourseDataProblem ? `\n${error.message}\n` : error);
    process.exitCode = 1;
  }
}
