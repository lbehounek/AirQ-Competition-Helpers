// The rule about the competitions index exists twice: in TypeScript for the web
// (`competitions/src/indexStore.ts`) and in `lib/competitionsIndex.js` for the
// synchronous main process. This suite runs both over identical folders and fails
// as soon as they answer differently.

import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadCompetitionsIndex as loadShared } from '../../competitions/src/index.ts';

const require = createRequire(import.meta.url);
const { loadCompetitionsIndex: loadDesktop } = require('../lib/competitionsIndex');
const { createStorageFiles } = require('../lib/storageFiles');

const NOW = '2026-12-23T10:00:00.000Z';
const A = 'comp-1790000000000-aaaaaa';
const B = 'comp-1795000000000-bbbbbb';

const entry = (id, over = {}) => ({
  id, name: `index ${id}`, discipline: 'precision', photoCount: 9, isActive: false,
  createdAt: '2026-11-01T08:00:00.000Z', lastModified: '2026-11-02T08:00:00.000Z', ...over,
});
const index = (competitions, activeCompetitionId = null) => ({ competitions, activeCompetitionId, version: 1 });
const session = (over = {}) => ({
  competition_name: 'ze souboru', createdAt: '2026-11-03T08:00:00.000Z', updatedAt: '2026-11-04T08:00:00.000Z',
  sets: { set1: { photos: [1, 2] }, set2: { photos: [3] } }, ...over,
});

/** corridors/session.json as Map Corridors stores it when it is merely opened. */
const untouchedMap = (over = {}) => ({
  id: 'corridors-x', version: 1, mapStyleId: 'mapbox-streets', discipline: 'rally', geojson: null,
  leftSegments: null, markers: [], groundMarkers: [], noGpsPhotos: [], noGpsTrayOpen: true, ...over,
});

/** Files below the storage root; a string is written as is, anything else as JSON. */
const FIXTURES = {
  'nothing at all': {},
  'an intact index': { 'competitions-index.json': index([entry(A, { workingDir: 'C:/x' })], A) },
  'an empty index over existing folders': {
    'competitions-index.json': index([]), [`competitions/${A}/session.json`]: session(),
  },
  'a missing index': {
    [`competitions/${A}/session.json`]: session(),
    [`competitions/${B}/session.json`]: session({ updatedAt: '2026-11-09T08:00:00.000Z' }),
  },
  'a sheet with a "no photo" cell': {
    [`competitions/${A}/session.json`]: session({ sets: { set1: { photos: [{ id: 'a' }, { id: 'b', isPlaceholder: true }] }, set2: { photos: [] } } }),
  },
  'a truncated index with a backup': {
    'competitions-index.json': '{"competitions":[{"id"',
    'competitions-index.bak.json': index([entry(A), entry(B, { workingDir: 'C:/x' }), entry('sample-plasy-blue')], B),
    [`competitions/${A}/session.json`]: session(),
    [`competitions/${B}/session.json`]: '{"half',
    'competitions/sample-plasy-blue/session.json': session(),
    'competitions/unrelated/session.json': session(),
  },
  'a zero-length index and a damaged backup': {
    'competitions-index.json': '', 'competitions-index.bak.json': '{',
    [`competitions/${A}/session.json`]: session({ createdAt: 'nonsense', updatedAt: 5, competition_name: ' ' }),
  },
  'one malformed entry among good ones': {
    'competitions-index.json': index([entry(A), { id: B, discipline: 'precision', workingDir: 'C:/x' }, null], A),
    [`competitions/${A}/session.json`]: session(),
    [`competitions/${B}/session.json`]: session(),
  },
  'an entry without a discipline': {
    'competitions-index.json': index([entry(A, { discipline: undefined })], A),
  },
  'an entry with an unknown discipline': {
    'competitions-index.json': index([entry(A, { discipline: 'aerobatics' })], A),
    [`competitions/${A}/session.json`]: session(),
  },
  // 2027-01-02: the list is lost, and only the map knows that the competition is one of ultralights.
  'ultralights, by the list and by the map': {
    'competitions-index.json': { competitions: [entry('comp-listed', { discipline: 'ul', ulClass: 'A' }), { id: A, discipline: 'ul', ulClass: 'A' }], version: 1 },
    [`competitions/${A}/session.json`]: session(),
    [`competitions/${A}/corridors/session.json`]: untouchedMap({ discipline: 'ul', ulClass: 'B', markers: [{ id: 'm' }] }),
    [`competitions/${B}/corridors/session.json`]: untouchedMap({ discipline: 'ul', ulClass: 'B', markers: [{ id: 'm' }] }),
    'competitions/comp-odd/corridors/session.json': untouchedMap({ discipline: 'ul', ulClass: 'C', markers: [{ id: 'm' }] }),
  },
  'an index of a wrong shape': {
    'competitions-index.json': [1, 2], [`competitions/${A}/session.json`]: session(),
  },
  'evidence in the corridors session only': {
    [`competitions/${A}/corridors/session.json`]: untouchedMap({ discipline: 'precision', markers: [{ id: 'm' }] }),
    [`competitions/${B}/corridors/session.json`]: untouchedMap({ geojson: { type: 'FeatureCollection', features: [] } }),
  },
  // The parity alone would also hold if both implementations were wrong, so the
  // expected ids of these two are checked as well; see EXPECTED_IDS.
  'folders that Map Corridors created again after a delete': {
    'competitions-index.json': index([]),
    [`competitions/${A}/corridors/session.json`]: untouchedMap(), [`competitions/${A}/photos/`]: null,
    [`competitions/${A}/map-picks.json`]: { picks: [] },
    [`competitions/${B}/corridors/session.json`]: untouchedMap({ discipline: 'precision' }),
  },
  'a map session next to other content': {
    'competitions/comp-ground/corridors/session.json': untouchedMap({ groundMarkers: [{ id: 'g' }] }),
    'competitions/comp-tray/corridors/session.json': untouchedMap({ noGpsPhotos: [{ photoId: 'p' }] }),
    'competitions/comp-odd/corridors/session.json': untouchedMap({ markers: { broken: true } }),
    'competitions/comp-list/corridors/session.json': [],
    'competitions/comp-half/corridors/session.json': '{"half',
    'competitions/comp-photo/corridors/session.json': untouchedMap(),
    'competitions/comp-photo/photos/p1.jpg': 'JPEG',
    'competitions/comp-copy/corridors/session.json': untouchedMap(),
    'competitions/comp-copy/corridors/session.damaged-x.json': '"{half"',
    'competitions/comp-new/corridors/session.json': untouchedMap(),
    'competitions/comp-new/session.json': session({ sets: {} }),
  },
  // 2027-01-01: variants are saved work, also where the map was cleared or its session is lost.
  'variants of a course': {
    'competitions/comp-only/corridors/variants.json': { version: 1, open: null, variants: [{ id: 'v' }] },
    'competitions/comp-cleared/corridors/session.json': untouchedMap(),
    'competitions/comp-cleared/corridors/variants.json': { version: 1, open: null, variants: [{ id: 'v' }] },
    'competitions/comp-torn/corridors/session.json': untouchedMap(),
    'competitions/comp-torn/corridors/variants.json': '{"half',
    'competitions/comp-empty/corridors/session.json': untouchedMap(),
    'competitions/comp-empty/corridors/variants.json': { version: 1, open: null, variants: [] },
    'competitions/comp-none/corridors/variants.json': { version: 1, open: null, variants: [] },
  },
  'folders without content': {
    [`competitions/${A}/`]: null, [`competitions/${B}/photos/`]: null,
    'competitions/comp-photos-only/photos/p1.jpg': 'JPEG',
  },
  // 2026-12-29: a second tab listed a competition whose photos were still being written.
  'competitions that are just being opened from a file': {
    'competitions-index.json': index([]),
    'opening-projects.json': { ids: ['comp-half', 'comp-empty', 'comp-whole', 'comp-torn', 'comp-nowhere', 7] },
    'competitions/comp-half/photos/p1.jpg': 'JPEG',
    'competitions/comp-half/corridors/session.json': untouchedMap({ markers: [{ id: 'm' }] }),
    'competitions/comp-empty/photos/p1.jpg': 'JPEG', 'competitions/comp-empty/session.json': '',
    // Whole although still noted: the note could not be removed. Nothing may hide it.
    'competitions/comp-whole/session.json': session(),
    'competitions/comp-torn/session.json': '{"half',
    'competitions/comp-other/photos/p1.jpg': 'JPEG',
  },
  'a damaged note about opened competitions': {
    'opening-projects.json': '{"ids', 'competitions/comp-half/photos/p1.jpg': 'JPEG',
  },
  'a note of a wrong shape': {
    'opening-projects.json': { ids: 'comp-half' }, 'competitions/comp-half/photos/p1.jpg': 'JPEG',
  },
  'a damaged index and no folders': { 'competitions-index.json': '{' },
  'an index that cannot be read': { 'competitions-index.json/': null, [`competitions/${A}/session.json`]: session() },
};

/** Ids both implementations must list, where agreeing with each other is not enough. */
const EXPECTED_IDS = {
  'competitions that are just being opened from a file': ['comp-other', 'comp-torn', 'comp-whole'],
  'a damaged note about opened competitions': ['comp-half'],
  // Regression, 2026-12-23: a deleted competition came back named by its raw id.
  'folders that Map Corridors created again after a delete': [],
  'variants of a course': ['comp-cleared', 'comp-only', 'comp-torn'],
  'a map session next to other content': [
    'comp-copy', 'comp-ground', 'comp-half', 'comp-list', 'comp-new', 'comp-odd', 'comp-photo', 'comp-tray',
  ],
};

let tmp;
beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-parity-'));
  for (const level of ['error', 'warn']) vi.spyOn(console, level).mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** Lay a fixture out in a new directory below `tmp`. A trailing `/` = directory. */
function layOut(name, files) {
  const root = path.join(tmp, name);
  fs.mkdirSync(path.join(root, 'competitions'), { recursive: true });
  for (const [rel, content] of Object.entries(files)) {
    const target = path.join(root, rel);
    if (rel.endsWith('/')) { fs.mkdirSync(target, { recursive: true }); continue; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, typeof content === 'string' ? content : JSON.stringify(content));
  }
  return root;
}

/** Result of one implementation: what it returned, or that it refused. */
const outcome = async (load) => {
  try {
    return await load();
  } catch {
    return 'refused';
  }
};

/** Index and backup as stored, plus the names of the files next to them. */
const stored = (root) => {
  const read = (name) => {
    try { return JSON.parse(fs.readFileSync(path.join(root, name), 'utf8')); } catch { return null; }
  };
  return {
    index: read('competitions-index.json'),
    backup: read('competitions-index.bak.json'),
    damaged: fs.readdirSync(root).filter((name) => name.includes('.damaged-')),
  };
};

it.each(Object.entries(FIXTURES))('web and desktop agree on %s', async (name, files) => {
  const webRoot = layOut('web', files);
  const desktopRoot = layOut('desktop', files);

  const storage = createStorageFiles(() => webRoot);
  const web = await outcome(() => loadShared(
    {
      readJSONResult: async (dir, file) => storage.readJsonResult(dir, file),
      writeJSON: async (dir, file, data) => storage.writeJson(dir, file, data),
      listDirectory: async (dir) => storage.listDirectory(dir),
      getDirectoryHandle: async (dir, child, options) => {
        try {
          return storage.getDirectory(dir, child, options?.create);
        } catch (e) {
          // As ElectronStorage translates it.
          throw Object.assign(new Error(e.message), { name: 'NotFoundError' });
        }
      },
    },
    { root: webRoot, competitionsDir: path.join(webRoot, 'competitions') },
    { now: NOW },
  ));
  const desktop = await outcome(() => loadDesktop(desktopRoot, { now: NOW }));

  expect(desktop).toEqual(web);
  if (EXPECTED_IDS[name]) expect(web.index.competitions.map((c) => c.id).sort()).toEqual(EXPECTED_IDS[name]);
  if (name === 'nothing at all') return; // only the web stores an empty index
  expect(stored(desktopRoot)).toEqual(stored(webRoot));
});
