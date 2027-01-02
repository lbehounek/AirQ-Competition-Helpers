// The clean-up rule exists twice: TypeScript for the web apps, CommonJS for
// the Electron main process (which has no build step). ARC-N08, 2026-12-23:
// such copies had drifted apart. Both are run on the same decision table here,
// so changing one without the other fails.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import * as desktopRule from '../lib/cleanupCandidates.js';
import * as sharedRule from '../../competitions/src/cleanup.ts';
import {
  CLEANUP_CASES, NOW_MS, daysAgo, entry, summarize,
} from '../../competitions/__tests__/fixtures/cleanupCases.mjs';

describe.each([
  ['desktop/lib', desktopRule],
  ['@airq/competitions', sharedRule],
])('detectCleanupCandidates from %s', (_source, rule) => {
  it.each(CLEANUP_CASES)('$name', ({ index, expected }) => {
    expect(summarize(rule.detectCleanupCandidates(index, { now: NOW_MS }))).toEqual(expected);
  });

  // Review of PR #151, finding F5, 2026-12-23: the date to show, readable even
  // when the entry's own `lastModified` is not.
  it('carries the last change it decided by', () => {
    const damaged = entry('damaged', 60, 0, { lastModified: 'nonsense' });
    const index = { competitions: [damaged], activeCompetitionId: null, version: 1 };
    const [candidate] = rule.detectCleanupCandidates(index, { now: NOW_MS });
    expect(candidate.changedAt).toBe(Date.parse(daysAgo(60)));
  });
});

/** The browser's side of reading, over the same files as the Windows one. */
const webStorage = {
  async getDirectoryHandle(parent, name) {
    const dir = path.join(parent, name);
    if (!fs.existsSync(dir)) throw Object.assign(new Error(`missing ${name}`), { name: 'NotFoundError' });
    return dir;
  },
  async readJSONResult(dir, name) {
    let text;
    try {
      text = fs.readFileSync(path.join(dir, name), 'utf8');
    } catch (e) {
      return e.code === 'ENOENT' ? { status: 'missing' } : { status: 'unreadable', reason: 'io', message: e.message };
    }
    try {
      return { status: 'ok', data: JSON.parse(text) };
    } catch (e) {
      return { status: 'unreadable', reason: 'parse', message: e.message, text };
    }
  },
  listDirectory: async (dir) => fs.readdirSync(dir, { withFileTypes: true }).map((e) => ({ name: e.name, isDirectory: e.isDirectory() })),
};

describe('findCleanupCandidates (desktop, real files)', () => {
  let competitionsDir;
  beforeEach(() => { competitionsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-cleanup-')); });
  afterEach(() => { fs.rmSync(competitionsDir, { recursive: true, force: true }); });

  const write = (relative, content = '') => {
    const file = path.join(competitionsDir, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, content);
  };

  it('uses the route file for the last change and the photo folder for the count', async () => {
    write('route-edited/corridors/session.json', JSON.stringify({ updatedAt: daysAgo(2) }));
    write('stale/photos/a');
    write('stale/photos/b');
    write('stale/photos/thumbs/a.jpg');
    const index = {
      competitions: [entry('route-edited', 60, 50), entry('stale', 60, 50), entry('no-folder', 60, 40)],
      activeCompetitionId: null,
      version: 1,
    };
    const result = await desktopRule.findCleanupCandidates(index, competitionsDir, { now: NOW_MS });
    expect(result.map((c) => [c.competition.id, c.competition.photoCount])).toEqual([
      ['stale', 2],
      ['no-folder', 3],
    ]);
  });

  // 2026-12-31: the date of the list stood in for a map that could not be read, so a
  // competition worked on yesterday could be offered for deletion. The web and Windows
  // also disagreed about a file with nothing but `null`, so both read the same files here.
  const map = 'worked-on/corridors/session.json';
  const variants = (savedAt) => write('worked-on/corridors/variants.json', JSON.stringify({ version: 1, variants: savedAt.map((at) => ({ savedAt: at })) }));
  it.each([
    ['damaged', () => write(map, '{ truncated'), false],
    ['empty', () => write(map, ''), false],
    ['just null', () => write(map, 'null'), false],
    ['locked', () => fs.mkdirSync(path.join(competitionsDir, map), { recursive: true }), false],
    ['changed yesterday', () => write(map, JSON.stringify({ updatedAt: daysAgo(1) })), false],
    ['old', () => write(map, JSON.stringify({ updatedAt: daysAgo(55) })), true],
    ['without a date', () => write(map, '{}'), true],
    ['not there', () => write('worked-on/corridors/route.kml'), true],
    ['not there, nor its folder', () => {}, true],
    // 2027-01-01: saving a variant of the course does not touch the map.
    ['old, with a variant saved yesterday', () => { write(map, JSON.stringify({ updatedAt: daysAgo(55) })); variants([daysAgo(50), daysAgo(1)]); }, false],
    ['old, with old variants', () => { write(map, JSON.stringify({ updatedAt: daysAgo(55) })); variants([daysAgo(51), daysAgo(52)]); }, true],
    ['old, with damaged variants', () => { write(map, JSON.stringify({ updatedAt: daysAgo(55) })); write('worked-on/corridors/variants.json', '{"half'); }, false],
    ['not there, with a variant saved yesterday', () => variants([daysAgo(1)]), false],
  ])('decides the same on the web and on Windows for a map that is %s', async (_kind, make, isOffered) => {
    make();
    const index = { competitions: [entry('worked-on', 60, 50), entry('stale', 60, 50)], activeCompetitionId: null, version: 1 };
    const expected = isOffered ? ['stale', 'worked-on'] : ['stale'];
    const ids = (candidates) => candidates.map((c) => c.competition.id).sort();
    expect(ids(await desktopRule.findCleanupCandidates(index, competitionsDir, { now: NOW_MS })), 'Windows').toEqual(expected);
    expect(ids(await sharedRule.findCleanupCandidates(index, webStorage, competitionsDir, { now: NOW_MS })), 'web').toEqual(expected);
  });

  // 2026-12-29: "Photos: 0" was shown for a competition whose folder could not be read.
  it('says whether the photos were really counted', async () => {
    fs.mkdirSync(path.join(competitionsDir, 'empty/photos'), { recursive: true });
    write('broken/photos', 'a file where the folder should be');
    const read = async (id) => {
      const { photosRead, photoCount } = await desktopRule.withFactsFromDisk(entry(id, 60, 0), competitionsDir);
      return [photosRead, photoCount];
    };
    expect(await read('empty')).toEqual([true, 0]);
    expect(await read('broken')).toEqual([false, 3]);
    expect(await read('no-folder')).toEqual([false, 3]);
  });
});
