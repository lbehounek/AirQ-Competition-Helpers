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

/** One year; safe only because the content hash is part of the file name. */
export const IMMUTABLE = 'public, max-age=31536000, immutable';

// Vite's own file-name alphabet. Anything else could act as glob syntax inside
// the generated rule, so such a file simply stays on the `no-cache` default.
const PLAIN_NAME = /^[A-Za-z0-9_.-]+$/;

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

/**
 * Content-hashed files one app shipped, as sorted names (empty = no assets/).
 * Vite puts only hashed output in `assets/`; un-hashed files such as vite.svg
 * live beside index.html and must keep revalidating.
 */
export function hashedAssets(publicDir, prefix) {
  const dir = join(publicDir, prefix, 'assets');
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile() && PLAIN_NAME.test(e.name))
    .map((e) => e.name)
    .sort();
}

/**
 * The committed config bound to a build. Returns a new firebase.json object:
 * `hosting.public` set to `publicValue`, plus one immutable rule per app that
 * names its shipped assets. The rules come LAST because matching rules apply in
 * order and the later value wins over the catch-all `no-cache`. Were that ever
 * to change, assets would only fall back to revalidation, and
 * scripts/check-web-hosting.mjs would report it after the deploy.
 */
export function buildHostingConfig(firebaseJson, publicDir, publicValue = publicDir) {
  const config = structuredClone(firebaseJson);
  const rules = appPrefixes(publicDir)
    .map((prefix) => ({ prefix, names: hashedAssets(publicDir, prefix) }))
    .filter(({ names }) => names.length > 0)
    .map(({ prefix, names }) => ({
      source: `${prefix}assets/@(${names.join('|')})`,
      headers: [{ key: 'Cache-Control', value: IMMUTABLE }],
    }));
  config.hosting.public = publicValue;
  config.hosting.headers = [...(config.hosting.headers ?? []), ...rules];
  return config;
}

/**
 * Rewrites a local server can answer by itself: those to a file. The ones to a
 * function would need a real project, so locally their address is a plain 404,
 * exactly as on a site where the function has not been deployed.
 */
export function staticRewrites(rewrites = []) {
  return rewrites.filter((r) => !r.function && !r.run);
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
