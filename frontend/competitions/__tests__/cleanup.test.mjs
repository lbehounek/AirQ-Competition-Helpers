import { describe, it, expect } from 'vitest';
import * as ops from '../src/index.ts';
import { CLEANUP_CASES, NOW_MS, daysAgo, entry, summarize } from './fixtures/cleanupCases.mjs';

// Regression, 2026-12-23: SEC-03, UX-05, STO-13, UX-06, UX-N06, ARC-N08.
// "Old" was measured from the CREATION date and the active competition was
// among the candidates, so an event prepared five weeks ahead was offered for
// deletion while it was still being worked on.
describe('detectCleanupCandidates — one rule for every surface', () => {
  it.each(CLEANUP_CASES)('$name', ({ index, expected }) => {
    expect(summarize(ops.detectCleanupCandidates(index, { now: NOW_MS }))).toEqual(expected);
  });
});

/**
 * Minimal directory tree behind the three storage calls `readCompetitionFacts`
 * makes. Handles are the nodes themselves; a missing directory rejects, as in
 * OPFS.
 */
const treeStorage = {
  async getDirectoryHandle(parent, name) {
    const child = parent.dirs?.[name];
    if (!child) throw Object.assign(new Error(`missing ${name}`), { name: 'NotFoundError' });
    return child;
  },
  async readJSON(dir, name) {
    return dir.files?.[name] ?? null;
  },
  async listDirectory(dir) {
    return [
      ...Object.keys(dir.files ?? {}).map((name) => ({ name, isDirectory: false })),
      ...Object.keys(dir.dirs ?? {}).map((name) => ({ name, isDirectory: true })),
    ];
  },
};

describe('findCleanupCandidates — last change across both apps', () => {
  const index = {
    competitions: [entry('route-edited', 60, 50), entry('stale', 60, 50)],
    activeCompetitionId: null,
    version: 1,
  };

  it('spares a competition whose route was edited recently (index never learns of it)', async () => {
    // Map Corridors writes only corridors/session.json, never the index.
    const competitionsDir = {
      dirs: {
        'route-edited': {
          dirs: { corridors: { files: { 'session.json': { updatedAt: daysAgo(2) } } } },
        },
        stale: {
          dirs: { corridors: { files: { 'session.json': { updatedAt: daysAgo(40) } } } },
        },
      },
    };
    const result = await ops.findCleanupCandidates(index, treeStorage, competitionsDir, { now: NOW_MS });
    expect(summarize(result)).toEqual([['stale', 'age', 40]]);
    expect(result[0].competition.lastModified).toBe(daysAgo(40));
  });

  it('counts the photo files on disk, not the editor grid count in the index', async () => {
    const competitionsDir = {
      dirs: { stale: { dirs: { photos: { files: { a: 1, b: 1, c: 1, d: 1 }, dirs: { thumbs: {} } } } } },
    };
    const result = await ops.findCleanupCandidates(index, treeStorage, competitionsDir, { now: NOW_MS });
    const counts = Object.fromEntries(result.map((c) => [c.competition.id, c.competition.photoCount]));
    // `route-edited` has no directory at all here, so its index count stands.
    expect(counts).toEqual({ stale: 4, 'route-edited': 3 });
  });

  it('does not touch the disk when nothing is a candidate', async () => {
    const untouchable = {
      getDirectoryHandle: () => { throw new Error('disk read'); },
      readJSON: () => { throw new Error('disk read'); },
      listDirectory: () => { throw new Error('disk read'); },
    };
    const fresh = { ...index, competitions: [entry('fresh', 60, 1)] };
    await expect(ops.findCleanupCandidates(fresh, untouchable, {}, { now: NOW_MS })).resolves.toEqual([]);
  });
});

describe('deleteCandidates — bulk delete with progress and partial failure', () => {
  it('continues past a failure and returns exactly what was not deleted', async () => {
    const candidates = ['a', 'b', 'c'].map((id) => ({ competition: entry(id, 60, 50), reason: 'age' }));
    const deleted = [];
    const progress = [];
    const failed = await ops.deleteCandidates(
      candidates,
      async (id) => {
        if (id === 'b') throw new Error('locked');
        deleted.push(id);
      },
      (candidate, position) => progress.push([candidate.competition.id, position]),
    );
    expect(deleted).toEqual(['a', 'c']);
    expect(failed.map((c) => c.competition.id)).toEqual(['b']);
    expect(progress).toEqual([['a', 1], ['b', 2], ['c', 3]]);
  });
});
