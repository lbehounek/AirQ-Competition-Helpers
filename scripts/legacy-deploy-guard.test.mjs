/**
 * SEC-14 / PAR-MC-N15 / ARC-N11, 2026-12-23: the superseded rsync scripts in
 * deployment/ ran `rsync --delete` against "user@host:" when the target folder
 * was left empty in deploy.conf, i.e. against the account's home directory.
 *
 * Run: node --test scripts/*.test.mjs (also in .github/workflows/test.yml).
 * The REAL scripts run in a throwaway copy with stub `rsync` and `pnpm` first on
 * PATH. The stubs only log their arguments, so nothing is built or sent.
 */

import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { REPO_ROOT } from './hosting-config.mjs';

const COMPLETE = { USER: 'deployer', HOST: 'host.example.com', REMOTE_DIR: '/srv/www/airq/', URL: 'https://example.com' };

/** Run one deploy script with a given config; returns `{ status, output, rsync }`. */
function run(env, config, args = []) {
  const root = mkdtempSync(join(tmpdir(), 'legacy-deploy-'));
  cpSync(join(REPO_ROOT, 'deployment'), join(root, 'deployment'), { recursive: true });
  for (const app of ['photo-helper', 'map-corridors']) mkdirSync(join(root, 'frontend', app, 'dist'), { recursive: true });
  writeFileSync(join(root, 'frontend/index.html'), '<!doctype html>');
  const log = join(root, 'rsync.log');
  const bin = join(root, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'rsync'), `#!/bin/sh\necho "$*" >> '${log}'\n`, { mode: 0o755 });
  writeFileSync(join(bin, 'pnpm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  const lines = Object.entries(config).map(([key, value]) => `${env.toUpperCase()}_${key}="${value}"`);
  writeFileSync(join(root, 'deployment/deploy.conf'), `${lines.join('\n')}\n`);
  const result = spawnSync('bash', [`deploy.${env}.sh`, ...args], {
    cwd: join(root, 'deployment'),
    env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    encoding: 'utf8',
  });
  return {
    status: result.status,
    output: result.stdout + result.stderr,
    rsync: existsSync(log) ? readFileSync(log, 'utf8') : '',
  };
}

for (const env of ['prod', 'dev']) {
  describe(`deployment/deploy.${env}.sh`, () => {
    const without = (key) => Object.fromEntries(Object.entries(COMPLETE).filter(([k]) => k !== key));

    for (const key of ['USER', 'HOST', 'REMOTE_DIR']) {
      test(`refuses when ${key} is empty or missing, before touching anything`, () => {
        for (const config of [{ ...COMPLETE, [key]: '' }, { ...COMPLETE, [key]: '  ' }, without(key)]) {
          const { status, output, rsync } = run(env, config);
          assert.notEqual(status, 0);
          assert.match(output, new RegExp(`${env.toUpperCase()}_${key}`));
          assert.equal(rsync, '');
        }
      });
    }

    test('refuses a target that is the home or root directory itself', () => {
      const targets = [
        '/', '//', '~', '~/', '.', './', '..', '../', '/srv/www/../..',
        // Other spellings of the same two folders; the first version of the guard
        // compared literal strings and let all of these through.
        '/.', '//.', '/./', '~/.', '~//', './.', '././/', '~ ', '/ ', ' /', '~/ ', '/\t',
        // The home directory as the remote side knows it, and what a remote shell
        // would expand to it or split into two targets.
        '/home/deployer', '/home/deployer/', '//home/./deployer/', '/home', '/root/', '/Users/deployer',
        '~deployer', '~deployer/', '\\$HOME/', '/srv/www/ /', '*',
      ];
      for (const dir of targets) {
        for (const args of [[], ['map-corridors']]) {
          const { status, rsync } = run(env, { ...COMPLETE, REMOTE_DIR: dir }, args);
          assert.notEqual(status, 0, dir);
          assert.equal(rsync, '', dir);
        }
      }
    });

    test('accepts every usual way to write a real subfolder', () => {
      for (const dir of ['/srv/www/airq', '~/airq/', 'www/airq/', './airq/', '/home/deployer/public_html/', '/www/', '/srv/my-site_2/a.example.com/']) {
        const { status, output, rsync } = run(env, { ...COMPLETE, REMOTE_DIR: dir });
        assert.equal(status, 0, `${dir}: ${output}`);
        assert.ok(rsync.includes(`deployer@host.example.com:${dir}\n`), dir);
      }
    });

    test('a complete config still deploys, with a pointer to the current way', () => {
      const { status, output, rsync } = run(env, COMPLETE);
      assert.equal(status, 0, output);
      assert.match(output, /scripts\/deploy-web\.sh/);
      assert.match(rsync, /--delete .*deployer@host\.example\.com:\/srv\/www\/airq\/$/m);
    });
  });
}
