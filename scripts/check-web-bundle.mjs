#!/usr/bin/env node
/**
 * Check the page tag and the map data in a built web bundle.
 *
 *   node scripts/check-web-bundle.mjs <public-dir>
 *
 * Run by scripts/build-web.sh. A unit test cannot see the bundle, and the usual
 * mistake shows no error: without the tag the apps work and only the numbers are
 * missing. It asserts:
 *
 *  - the page of every app exists and carries exactly one bare tag, before the
 *    app's own script;
 *  - /t.js is exactly the script the build plugin makes, and only at the root;
 *  - nothing a visitor downloads explains the tag. Filter lists look for such
 *    words, see docs/architecture/web-statistics-design.md;
 *  - the map data of course drawing are there, exactly the published ones and in one
 *    version (scripts/fetch-course-data.mjs). Without them the app starts and only the
 *    offers for a leg are missing;
 *  - the worker that searches the ways of a leg is there and used. Without it the app
 *    searches in the page itself, which stands still for seconds.
 *
 * Exit codes: 0 all pass, 1 any problem, 2 usage error. Standard library only.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import { PAGE_TAG, pageScript } from '../frontend/shared-usage/vitePlugin.ts';
import { CourseDataProblem, publishedManifest, shippedProblems } from './fetch-course-data.mjs';
import { COURSE_DATA, appPrefixes } from './hosting-config.mjs';

/**
 * The apps a complete bundle holds. Written down, because a list read from the
 * bundle cannot miss anything.
 */
const APPS = ['/', '/photo-helper/', '/map-corridors/'];
/** Words that must not appear in a page at all. */
const PAGE_WORDS = /umami|analytics|tracking|pixel|\/api\/send/i;
/**
 * Words that must not appear in any script or stylesheet. Shorter than the list
 * for pages: "pixel" and "tracking" are ordinary words of the map renderer and
 * of the PDF library ("pixelRatio", letter "tracking"), so there they say
 * nothing about statistics and cannot be avoided.
 */
const CODE_WORDS = /umami|analytics|\/api\/send/i;
/** Names under which a file would be blocked. */
const FILE_WORDS = /umami|analytics|track|event|pixel|usage|stats/i;

/** The workers of course drawing: the way search and the corridors. Without them the page would do their work and stand still. */
const WORKERS = ['legSearch', 'corridors'];

/** All files below a directory, as absolute paths. */
function filesBelow(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) =>
    e.isDirectory() ? filesBelow(join(dir, e.name)) : [join(dir, e.name)]);
}

/** Problems of one page: tag missing, doubled, too late or explained. */
function pageProblems(html) {
  const problems = [];
  const count = html.split(PAGE_TAG).length - 1;
  if (count !== 1) problems.push(`has ${count} page tags, expected 1`);
  // Not `index-DPmfbPWt.js`: the hash of a script may end in t as well.
  if ((html.match(/(?<![\w-])t\.js/g) ?? []).length !== 1) problems.push('refers to t.js outside the exact tag');
  const appScript = html.indexOf('type="module"');
  if (appScript >= 0 && html.indexOf(PAGE_TAG) > appScript) problems.push('loads the app before the page tag');
  if (html.includes('<!--')) problems.push('contains an HTML comment');
  const word = PAGE_WORDS.exec(html)?.[0];
  if (word) problems.push(`contains "${word}"`);
  return problems;
}

/**
 * Every problem of a bundle, as `path: problem` lines (empty = pass). `manifest` says
 * which map data belong to it.
 */
export function checkWebBundle(publicDir, manifest) {
  const files = filesBelow(publicDir);
  const name = (file) => relative(publicDir, file).replaceAll('\\', '/');
  // An app this script has never heard of is checked as well.
  const pages = [...new Set([...APPS, ...appPrefixes(publicDir)])].flatMap((prefix) => {
    const page = join(publicDir, prefix, 'index.html');
    if (!existsSync(page)) return [`${name(page)}: missing`];
    return pageProblems(readFileSync(page, 'utf8')).map((p) => `${name(page)}: ${p}`);
  });

  const scripts = files.filter((f) => basename(f) === 't.js');
  const script = scripts.length === 1 && dirname(scripts[0]) === resolve(publicDir) ? scripts[0] : null;
  const scriptProblems = !script
    ? [`t.js: expected once, at the root; found ${scripts.length ? scripts.map(name).join(', ') : 'nowhere'}`]
    : readFileSync(script, 'utf8') === pageScript() ? [] : ['t.js: differs from the script the build makes'];

  const names = files.map(name).filter((f) => FILE_WORDS.test(f)).map((f) => `${f}: file name would be blocked`);
  const code = files.filter((f) => /\.(m?js|css|json|svg|txt)$/.test(f)).flatMap((f) => {
    const word = CODE_WORDS.exec(readFileSync(f, 'utf8'))?.[0];
    return word ? [`${name(f)}: contains "${word}"`] : [];
  });
  const worker = WORKERS.flatMap((kind) => {
    // As the build names it.
    const pattern = new RegExp(`^map-corridors/assets/${kind}\\.worker-[\\w-]+\\.js$`);
    const found = files.filter((f) => pattern.test(name(f))).map((f) => basename(f));
    const isUsed = found.length === 1 && files.some((f) => /\.js$/.test(f) && basename(f) !== found[0] && readFileSync(f, 'utf8').includes(found[0]));
    return isUsed ? [] : [`map-corridors/assets/${kind}.worker-*.js: expected once and used by a script; found ${found.join(', ') || 'nowhere'}`];
  });
  const data = shippedProblems(join(publicDir, COURSE_DATA), manifest).map((p) => `${COURSE_DATA.slice(1)}${p}`);
  return [...pages, ...scriptProblems, ...names, ...code, ...worker, ...data];
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [publicDir] = process.argv.slice(2);
  if (!publicDir || !existsSync(join(publicDir, 'index.html'))) {
    console.error('usage: check-web-bundle.mjs <public-dir> (public-dir must hold the built bundle)');
    process.exit(2);
  }
  let problems;
  try {
    problems = checkWebBundle(resolve(publicDir), publishedManifest());
  } catch (error) {
    if (!(error instanceof CourseDataProblem)) throw error;
    problems = [error.message]; // no usable manifest, so nothing to compare the data with
  }
  problems.forEach((p) => console.error(`FAIL ${p}`));
  if (problems.length === 0) console.log('PASS page tag and script in every app of the bundle, search worker and map data complete');
  process.exit(problems.length ? 1 : 0);
}
