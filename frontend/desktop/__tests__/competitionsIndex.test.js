// A competition that holds nothing but an unfinished drawing of a course is work of the
// user. A list that is made again from the folders must have it, on Windows and on the web:
// both have the rule (see competitionsIndexParity.test.js), so both are asked here.

import { afterEach, beforeEach, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { isUntouchedCorridorsSession } from '../../competitions/src/index.ts';

const { loadCompetitionsIndex } = createRequire(import.meta.url)('../lib/competitionsIndex');

const untouched = { id: 'x', discipline: 'rally', geojson: null, markers: [], groundMarkers: [], noGpsPhotos: [] };
const draft = { version: 1, course: null, points: [{ id: 'a', at: [14, 50] }], legs: [], rules: null, dataVersion: null };

let root;
beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-index-')); });
afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

it.each([
  ['no draft', untouched, false],
  ['a removed draft', { ...untouched, drawingDraft: null }, false],
  ['a draft', { ...untouched, drawingDraft: draft }, true],
  ['a damaged draft', { ...untouched, drawingDraft: 'damaged' }, true],
])('a map with %s', (_name, session, isContent) => {
  const dir = path.join(root, 'competitions', 'comp-1', 'corridors');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'session.json'), JSON.stringify(session));
  const { index } = loadCompetitionsIndex(root, { log: { warn() {}, error() {} } });
  expect(index.competitions.map(({ id }) => id)).toEqual(isContent ? ['comp-1'] : []);
  expect(isUntouchedCorridorsSession(session)).toBe(!isContent);
});
