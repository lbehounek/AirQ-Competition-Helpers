/**
 * Runs the tests of the Python that makes the map data of course drawing (2026-12-31), so
 * that they are part of `node --test scripts/*.test.mjs`. They need no package of Python.
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { REPO_ROOT } from './hosting-config.mjs';

test('the rules of build_network.py', () => {
  // -B: no __pycache__ in the repository.
  const { status, stderr, error } = spawnSync('python3', ['-B', join(REPO_ROOT, 'scripts/route-network/test_build_network.py')], { encoding: 'utf8' });
  assert.equal(error, undefined, 'python3 is needed');
  assert.equal(status, 0, stderr);
  assert.match(stderr, /Ran [1-9]\d* tests/);
});
