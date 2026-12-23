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

/**
 * Deploy to `live` with the given exit codes of the Firebase CLI and of the
 * verification. Returns `{ status, output, usedConfig, leftConfig }`: whether the
 * generated config existed during the deploy and after the script ended.
 */
function deploy({ firebaseExit = 0, verifyExit = 0 } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'deploy-web-'));
  const scripts = join(root, 'scripts');
  const bin = join(root, 'bin');
  for (const dir of [scripts, bin, join(root, 'public')]) mkdirSync(dir);
  for (const file of ['firebase.json', 'scripts/deploy-web.sh', 'scripts/hosting-config.mjs']) {
    cpSync(join(REPO_ROOT, file), join(root, file));
  }
  writeFileSync(join(root, 'public/index.html'), '<!doctype html>');
  writeFileSync(join(scripts, 'build-web.sh'), 'exit 0\n');
  writeFileSync(join(scripts, 'check-web-hosting.mjs'), `process.exit(${verifyExit});\n`);
  // The stub notes whether the config was there when the CLI needed it.
  const pnpm = `#!/bin/sh\n[ -f '${join(root, CONFIG)}' ] && touch '${join(root, 'used')}'\nexit ${firebaseExit}\n`;
  writeFileSync(join(bin, 'pnpm'), pnpm, { mode: 0o755 });
  // WEB_OUT is set so a value exported in the developer's shell cannot leak in.
  const { status, stdout, stderr } = spawnSync('bash', [join(scripts, 'deploy-web.sh'), 'live'], {
    cwd: root,
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, WEB_OUT: 'public' },
    encoding: 'utf8',
  });
  return {
    status,
    output: stdout + stderr,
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
