/**
 * Review of #149, 2026-12-23: deploy-web.sh writes a Hosting config for every
 * deploy but removed it only on its last lines, so a failed `firebase deploy`
 * left the file in the repo root.
 *
 * Run: node --test scripts/*.test.mjs (also in .github/workflows/test.yml).
 * The REAL script runs in a throwaway copy. The build, the verification and
 * `pnpm` (which starts the Firebase CLI) are stubs, so nothing is published.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { REPO_ROOT } from './hosting-config.mjs';

const CONFIG = '.firebase-deploy.generated.json';
const KEY = `made-up-${'k'.repeat(30)}`;

/**
 * Deploy with the given exit codes of the Firebase CLI and of the verification, to
 * `live` and with a key of the maps unless said otherwise. `envrc` is the text of the
 * `.envrc` in the folder. Returns `{ status, output, built, usedConfig, leftConfig }`:
 * whether the build ran, and whether the generated config existed during the deploy and
 * after the script ended.
 */
function deploy({ firebaseExit = 0, verifyExit = 0, dataExit = 0, channel = 'live', env = { MAPYCZ_TOKEN_WEB: KEY }, envrc = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'deploy-web-'));
  const scripts = join(root, 'scripts');
  const bin = join(root, 'bin');
  for (const dir of [scripts, bin, join(root, 'public')]) mkdirSync(dir);
  for (const file of ['firebase.json', 'scripts/deploy-web.sh', 'scripts/hosting-config.mjs']) {
    cpSync(join(REPO_ROOT, file), join(root, file));
  }
  writeFileSync(join(root, 'public/index.html'), '<!doctype html>');
  if (envrc !== null) writeFileSync(join(root, '.envrc'), envrc);
  writeFileSync(join(scripts, 'build-web.sh'), `touch '${join(root, 'built')}'\n`);
  writeFileSync(join(scripts, 'check-web-hosting.mjs'), `process.exit(${verifyExit});\n`);
  // Only the form that refuses data which are not good enough for users.
  writeFileSync(join(scripts, 'fetch-course-data.mjs'), `process.exit(process.argv[2] === '--release' ? ${dataExit} : 9);\n`);
  // The stub notes whether the config was there when the CLI needed it.
  const pnpm = `#!/bin/sh\n[ -f '${join(root, CONFIG)}' ] && touch '${join(root, 'used')}'\nexit ${firebaseExit}\n`;
  writeFileSync(join(bin, 'pnpm'), pnpm, { mode: 0o755 });
  // Only what is named here: neither the output folder nor a key from the developer's
  // shell may get in.
  const { status, stdout, stderr } = spawnSync('bash', [join(scripts, 'deploy-web.sh'), channel], {
    cwd: root,
    env: { HOME: root, PATH: `${bin}:${process.env.PATH}`, WEB_OUT: 'public', ...env },
    encoding: 'utf8',
  });
  return {
    status,
    output: stdout + stderr,
    built: existsSync(join(root, 'built')),
    usedConfig: existsSync(join(root, 'used')),
    leftConfig: existsSync(join(root, CONFIG)),
  };
}

describe('deploy-web.sh removes its generated Hosting config', () => {
  test('after a verified deploy', () => {
    const { status, output, usedConfig, leftConfig } = deploy();
    assert.equal(status, 0, output);
    assert.ok(usedConfig, 'the config must exist while the CLI runs');
    assert.equal(leftConfig, false);
  });
  test('after a failed firebase deploy, keeping its exit code', () => {
    const { status, output, usedConfig, leftConfig } = deploy({ firebaseExit: 3 });
    assert.equal(status, 3, output);
    assert.ok(usedConfig);
    assert.equal(leftConfig, false);
  });
  test('after a failed verification, which still fails the run', () => {
    const { status, output, leftConfig } = deploy({ verifyExit: 1 });
    assert.equal(status, 1);
    assert.match(output, /VERIFICATION FAILED/);
    assert.equal(leftConfig, false);
  });
});

// Review of 2026-12-31: a deploy without the key went through and said success, while
// everybody would have got the maps of Esri instead of Mapy.com.
describe('deploy-web.sh and the key of Mapy.com', () => {
  for (const [name, options] of Object.entries({
    'is not set': { env: {} },
    'is empty': { env: { MAPYCZ_TOKEN_WEB: '' } },
    'is set but not exported, so the build would not get it': { env: {}, envrc: `MAPYCZ_TOKEN_WEB=${KEY}\n` },
    'is missing and the opt-out has another value': { env: { LIVE_WITHOUT_MAPY_KEY: '0' } },
  })) {
    test(`production stops before the build when the key ${name}`, () => {
      const { status, output, built, usedConfig } = deploy(options);
      assert.notEqual(status, 0);
      assert.match(output, /MAPYCZ_TOKEN_WEB is not set/);
      assert.match(output, /LIVE_WITHOUT_MAPY_KEY=1/);
      assert.deepEqual([built, usedConfig], [false, false], 'nothing may be built or published');
      assert.ok(!output.includes(KEY));
    });
  }
  test('production goes on with a key, also from .envrc, and never prints it', () => {
    for (const options of [{}, { env: {}, envrc: `export MAPYCZ_TOKEN_WEB=${KEY}\n` }]) {
      const { status, output, built } = deploy(options);
      assert.equal(status, 0, output);
      assert.ok(built);
      assert.ok(!output.includes(KEY));
    }
  });
  test('production goes on without one when that is asked for, and says so', () => {
    const { status, output, built } = deploy({ env: { LIVE_WITHOUT_MAPY_KEY: '1' } });
    assert.equal(status, 0, output);
    assert.ok(built);
    assert.match(output, /WITHOUT the key of Mapy\.com on purpose/);
  });
  test('a preview needs no key', () => {
    const { built, output } = deploy({ channel: 'web-preview', env: {} });
    assert.ok(built, output);
    assert.doesNotMatch(output, /REFUSING/);
  });
});

// 2027-01-01: data without airfields and without the border of the country went to users unnoticed.
describe('deploy-web.sh and the map data', () => {
  test('production stops before the build when they are not good enough for a release', () => {
    const { status, built, usedConfig } = deploy({ dataExit: 1 });
    assert.equal(status, 1);
    assert.deepEqual([built, usedConfig], [false, false]);
  });
  test('a preview can be made with them', () => {
    const { built, output } = deploy({ dataExit: 1, channel: 'web-preview' });
    assert.ok(built, output);
  });
});
