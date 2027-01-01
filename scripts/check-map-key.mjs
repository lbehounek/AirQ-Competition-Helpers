#!/usr/bin/env node
/**
 * Check where the key of Mapy.com ended up in a built web bundle.
 *
 *   MAP_KEY=<key> node scripts/check-map-key.mjs <public-dir>
 *
 * Run by scripts/build-web.sh when the build was given a key. The key has no shape to look
 * for, so it is compared with the one the build was given. It has to be in a script of the map
 * tool, or the web is published with other maps than intended and nothing says so (review of
 * 2026-12-31), and in no other file: each is one more place to forget when the key changes.
 *
 * The key comes in the environment, because arguments are visible to every program on the
 * computer. Only yes or no and the names of files are printed.
 *
 * Exit codes: 0 in the right place only, 1 any problem, 2 usage error. Standard library only.
 */

import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

/** The scripts of the only app that draws maps. */
const MAP_SCRIPT = /^map-corridors\/assets\/[^/]+\.js$/;

/** Every file that holds `key`: `{ expected, elsewhere }`, names relative to `publicDir`. */
export function filesWithKey(publicDir, key) {
  if (!key) throw new Error('no key to look for');
  const names = readdirSync(publicDir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(publicDir, join(entry.parentPath, entry.name)).replaceAll('\\', '/'));
  // As bytes: some of the files are packed data.
  const found = names.filter((name) => readFileSync(join(publicDir, name)).includes(key)).sort();
  return { expected: found.filter((name) => MAP_SCRIPT.test(name)), elsewhere: found.filter((name) => !MAP_SCRIPT.test(name)) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const [publicDir] = process.argv.slice(2), key = process.env.MAP_KEY;
  if (!publicDir || !existsSync(publicDir) || !key) {
    console.error('usage: MAP_KEY=<key> check-map-key.mjs <public-dir>');
    process.exit(2);
  }
  const { expected, elsewhere } = filesWithKey(resolve(publicDir), key);
  console.log(`key of Mapy.com in the map tool: ${expected.length ? `yes (${expected.join(', ')})` : 'no'}`);
  console.log(`key of Mapy.com anywhere else: ${elsewhere.length ? `yes (${elsewhere.join(', ')})` : 'no'}`);
  const isRight = expected.length > 0 && elsewhere.length === 0;
  if (!isRight) console.error('FAIL the key has to be in the scripts of the map tool, and only there');
  process.exit(isRight ? 0 : 1);
}
