/**
 * The build of the airspace must stop at what the app cannot draw, not leave it out.
 * Run: node --test scripts/*.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const PROGRAM_DIR = fileURLToPath(new URL('route-network', import.meta.url));
const SQUARE = [[15, 50], [15.1, 50], [15.1, 50.1], [15, 50]];
const HOLE = [[15.02, 50.01], [15.04, 50.01], [15.04, 50.02], [15.02, 50.01]];

/** Build the file from one area with these rings, without asking the server for anything. */
function build(coordinates) {
  const target = join(mkdtempSync(join(tmpdir(), 'airspace-')), 'airspace.json');
  const item = {
    name: 'LKR1 TEST', type: 1, geometry: { type: 'Polygon', coordinates },
    lowerLimit: { value: 0, unit: 1, referenceDatum: 0 }, upperLimit: { value: 95, unit: 6, referenceDatum: 2 },
  };
  const program = 'import json, sys, build_airspace as b; b.fetch = lambda *_: [json.loads(sys.argv[1])]; b.main("CZ", sys.argv[2])';
  const result = spawnSync('python3', ['-B', '-c', program, JSON.stringify(item), target], { cwd: PROGRAM_DIR, encoding: 'utf8', env: { ...process.env, OPENAIP_API_KEY: 'none' } });
  return { ...result, read: () => JSON.parse(readFileSync(target, 'utf8')) };
}

test('an area of one ring is kept', () => {
  const { status, stderr, read } = build([SQUARE]);
  assert.equal(status, 0, stderr);
  assert.deepEqual(read().areas, [{ name: 'LKR1 TEST', kind: 'R', from: 'GND', to: 'FL 95', ground: true, ring: SQUARE }]);
});

// 2026-12-31: a hole in an area was left out without a word.
test('an area with a hole stops the build and is named', () => {
  const { status, stderr } = build([SQUARE, HOLE]);
  assert.notEqual(status, 0);
  assert.match(stderr, /LKR1 TEST: an area of 2 rings/);
});
