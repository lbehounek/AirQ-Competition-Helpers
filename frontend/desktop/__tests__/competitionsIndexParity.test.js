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
  'an index of a wrong shape': {
    'competitions-index.json': [1, 2], [`competitions/${A}/session.json`]: session(),
  },
  'evidence in the corridors session only': {
    [`competitions/${A}/corridors/session.json`]: { discipline: 'precision' },
    [`competitions/${B}/corridors/session.json`]: { discipline: 'rally' },
  },
  'folders without content': {
    [`competitions/${A}/`]: null, [`competitions/${B}/photos/`]: null,
    'competitions/comp-photos-only/photos/p1.jpg': 'JPEG',
  },
  'a damaged index and no folders': { 'competitions-index.json': '{' },
  'an index that cannot be read': { 'competitions-index.json/': null, [`competitions/${A}/session.json`]: session() },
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
  if (name === 'nothing at all') return; // only the web stores an empty index
  expect(stored(desktopRoot)).toEqual(stored(webRoot));
});
