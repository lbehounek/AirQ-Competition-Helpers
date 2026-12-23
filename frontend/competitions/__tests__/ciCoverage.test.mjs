// Regression, 2026-12-23 (review of SEC-03 / ARC-N08): CI listed its packages
// by hand and left out @airq/desktop, so neither the launcher clean-up tests
// nor the desktop half of the shared clean-up table ever ran there. Lives in
// this package because CI did run it, so the check cannot be skipped with the
// package it is about.
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const FRONTEND = fileURLToPath(new URL('../../', import.meta.url));
const WORKFLOW = fileURLToPath(new URL('../../../.github/workflows/test.yml', import.meta.url));

describe('CI unit tests', () => {
  it('run for every workspace package that has a test script', () => {
    const tested = fs.readdirSync(FRONTEND)
      .map((dir) => `${FRONTEND}${dir}/package.json`)
      .filter((file) => fs.existsSync(file))
      .map((file) => JSON.parse(fs.readFileSync(file, 'utf8')))
      .filter((pkg) => pkg.scripts?.test)
      .map((pkg) => pkg.name);
    const loop = /for pkg in ([^;]+); do/.exec(fs.readFileSync(WORKFLOW, 'utf8'));
    expect(loop?.[1].trim().split(/\s+/).sort()).toEqual(tested.sort());
  });
});
