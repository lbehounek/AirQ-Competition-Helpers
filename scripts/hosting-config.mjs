#!/usr/bin/env node
/**
 * Hosting config for ONE concrete build, derived from the committed firebase.json.
 *
 *   node scripts/hosting-config.mjs <public-dir> <out-file>
 *
 * Why the committed file alone is not enough (SEC-04 / PAR-MC-N08): Firebase
 * matches header rules against the REQUESTED path, whether or not the file
 * exists. A rule such as "every *.js is immutable for a year" therefore also
 * stamps the 404 for a chunk that is gone after a deploy (measured on the live
 * site 2026-12-23: /nope-xyz.js -> 404, max-age=31536000, immutable). The
 * browser would keep that 404 for a year, even after a rollback brings the
 * chunk back. A glob cannot say "only if the file exists", so the long-cache
 * rules are written here, by name, from the files the build really produced.
 *
 * The committed firebase.json is the safe default on its own: everything is
 * `no-cache` (revalidated by ETag), so a deploy that skips this step is slower,
 * never stale.
 *
 * Standard library only.
 */

import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

/**
 * One year; safe only because the content hash is part of the address: of the file name
 * in `assets/`, of the version directory for the map data (scripts/fetch-course-data.mjs).
 */
export const IMMUTABLE = 'public, max-age=31536000, immutable';

// Vite's own file-name alphabet. Anything else could act as glob syntax inside
// the generated rule, so such a file simply stays on the `no-cache` default.
const PLAIN_NAME = /^[A-Za-z0-9_.-]+$/;

/**
 * The longest `source` of a rule. Hosting takes a longer one without a word and then never matches it:
 * measured on a preview channel 2027-01-01, 390 characters worked and 410 did not (their documentation names no
 * limit). Until then one rule named all files of a directory, and the map tool and the map data outgrew it.
 */
export const MAX_SOURCE = 250;

/** As few `source` globs as possible naming all the files of one directory, none over MAX_SOURCE. A file whose name alone is too long stays on `no-cache`. */
function sourcesFor(dir, names) {
  const glob = (some) => `${dir}@(${some.join('|')})`;
  const groups = [];
  for (const name of names.filter((one) => glob([one]).length <= MAX_SOURCE)) {
    const last = groups.at(-1);
    if (last && glob([...last, name]).length <= MAX_SOURCE) last.push(name);
    else groups.push([name]);
  }
  return groups.map(glob);
}

/**
 * URL prefixes of the apps in a built bundle: `['/', '/map-corridors/', ...]`.
 * An app is the root or any direct subdirectory holding its own index.html.
 */
export function appPrefixes(publicDir) {
  const subApps = readdirSync(publicDir, { withFileTypes: true })
    .filter((e) => e.isDirectory() && existsSync(join(publicDir, e.name, 'index.html')))
    .map((e) => `/${e.name}/`)
    .sort();
  return ['/', ...subApps];
}

/** Names of the files, or of the directories, directly in one directory of a bundle, sorted. */
function namesIn(publicDir, urlDir, isWanted) {
  const dir = join(publicDir, urlDir);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => isWanted(e) && PLAIN_NAME.test(e.name))
    .map((e) => e.name)
    .sort();
}
const filesIn = (publicDir, urlDir) => namesIn(publicDir, urlDir, (e) => e.isFile());
const directoriesIn = (publicDir, urlDir) => namesIn(publicDir, urlDir, (e) => e.isDirectory());

/**
 * Content-hashed files one app shipped, as sorted names (empty = no assets/).
 * Vite puts only hashed output in `assets/`; un-hashed files such as vite.svg
 * live beside index.html and must keep revalidating.
 */
export function hashedAssets(publicDir, prefix) {
  return filesIn(publicDir, `${prefix}assets/`);
}

/** Where the bundle has the map data of course drawing, one directory per version. */
export const COURSE_DATA = '/map-corridors/course-data/';

/**
 * The shipped map data, per directory: `[{ dir: '/map-corridors/course-data/<version>/road/',
 * names: ['75_251.bin', ...] }]`, the directory of a version before its layers. Empty
 * without data; whether they are complete is for scripts/check-web-bundle.mjs to say.
 */
export function courseDataFiles(publicDir) {
  return directoriesIn(publicDir, COURSE_DATA)
    .map((version) => `${COURSE_DATA}${version}/`)
    .flatMap((dir) => [dir, ...directoriesIn(publicDir, dir).map((layer) => `${dir}${layer}/`)])
    .map((dir) => ({ dir, names: filesIn(publicDir, dir) }));
}

/**
 * The committed config bound to a build. Returns a new firebase.json object:
 * `hosting.public` set to `publicValue`, plus immutable rules for each directory of
 * assets and of map data, naming the shipped files. The rules come LAST because matching rules apply in
 * order and the later value wins over the catch-all `no-cache`. Were that ever
 * to change, assets would only fall back to revalidation, and
 * scripts/check-web-hosting.mjs would report it after the deploy.
 */
export function buildHostingConfig(firebaseJson, publicDir, publicValue = publicDir) {
  const config = structuredClone(firebaseJson);
  const assets = appPrefixes(publicDir)
    .map((prefix) => ({ dir: `${prefix}assets/`, names: hashedAssets(publicDir, prefix) }));
  const rules = [...assets, ...courseDataFiles(publicDir)]
    .flatMap(({ dir, names }) => sourcesFor(dir, names))
    .map((source) => ({
      source,
      headers: [{ key: 'Cache-Control', value: IMMUTABLE }],
    }));
  config.hosting.public = publicValue;
  config.hosting.headers = [...(config.hosting.headers ?? []), ...rules];
  return config;
}

/** The firebase.json committed at the repo root. */
export function readFirebaseJson() {
  return JSON.parse(readFileSync(join(REPO_ROOT, 'firebase.json'), 'utf8'));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [publicDir, outFile] = process.argv.slice(2);
  if (!publicDir || !outFile) {
    console.error('usage: hosting-config.mjs <public-dir> <out-file>');
    process.exit(2);
  }
  const config = buildHostingConfig(readFirebaseJson(), publicDir);
  writeFileSync(outFile, `${JSON.stringify(config, null, 2)}\n`);
}
