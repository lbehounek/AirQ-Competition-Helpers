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
  async readJSONResult(dir, name) {
    const data = dir.files?.[name];
    if (data === 'swapped') return { status: 'unreadable', reason: 'io', message: 'swapped' };
    return data ? { status: 'ok', data } : { status: 'missing' };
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

  // 2026-12-31: the date of the list stood in for a map that was just being saved, so the
  // competition being worked on was offered, and passed the check right before the delete.
  it('spares a competition whose map is there and cannot be read', async () => {
    const competitionsDir = {
      dirs: { 'route-edited': { dirs: { corridors: { files: { 'session.json': 'swapped' } } } }, stale: { dirs: {} } },
    };
    const result = await ops.findCleanupCandidates(index, treeStorage, competitionsDir, { now: NOW_MS });
    expect(summarize(result)).toEqual([['stale', 'age', 50]]);
    const listed = { competition: index.competitions[0], reason: 'age', daysOld: 50 };
    expect(await ops.isStillCandidate(listed, index, treeStorage, competitionsDir)).toBe(false);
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

  // 2026-12-29: the start page wrote "Photos: 0" for a competition whose folder it
  // could not read, in the list and in the question before a delete.
  it('says whether the photos were really counted', async () => {
    const competitionsDir = { dirs: { stale: { dirs: { photos: { files: {} } } } } };
    const result = await ops.findCleanupCandidates(index, treeStorage, competitionsDir, { now: NOW_MS });
    const read = Object.fromEntries(result.map((c) => [c.competition.id, [c.competition.photosRead, c.competition.photoCount]]));
    expect(read).toEqual({ stale: [true, 0], 'route-edited': [false, 3] });
  });

  it('does not touch the disk when nothing is a candidate', async () => {
    const untouchable = {
      getDirectoryHandle: () => { throw new Error('disk read'); },
      readJSONResult: () => { throw new Error('disk read'); },
      listDirectory: () => { throw new Error('disk read'); },
    };
    const fresh = { ...index, competitions: [entry('fresh', 60, 1)] };
    await expect(ops.findCleanupCandidates(fresh, untouchable, {}, { now: NOW_MS })).resolves.toEqual([]);
  });
});

// Review of the clean-up change, 2026-12-23: the list a user confirms can be
// out of date by the time the delete runs.
describe('isStillCandidate — checked again right before the delete', () => {
  const listed = { competition: entry('stale', 60, 50), reason: 'age', daysOld: 50 };
  // `isStillCandidate` uses the real clock, so ages are taken from it here.
  const realDaysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
  const check = (changedDaysAgo, activeCompetitionId = null, shownDaysAgo = 50) => ops.isStillCandidate(
    { ...listed, competition: { ...listed.competition, lastModified: realDaysAgo(shownDaysAgo) } },
    {
      competitions: [{ ...listed.competition, lastModified: realDaysAgo(changedDaysAgo) }],
      activeCompetitionId,
      version: 1,
    },
    treeStorage,
    {},
  );

  it('spares one that was edited or opened since, even if it is still old', async () => {
    expect(await check(0)).toBe(false);
    expect(await check(40)).toBe(false);
    expect(await check(51, 'stale')).toBe(false);
  });

  it('allows a retry after a half-finished delete took the newer route file away', async () => {
    expect(await check(55)).toBe(true);
  });
});

// Review of PR #151, finding F5, 2026-12-23: a dialog that formatted
// `lastModified` itself showed "Invalid Date" for a damaged entry.
describe('changedAt — the date a dialog shows', () => {
  it('is the last change, or the creation date when that is unreadable', () => {
    const index = {
      competitions: [entry('fine', 60, 50), entry('damaged', 60, 0, { lastModified: 'nonsense' })],
      activeCompetitionId: null,
      version: 1,
    };
    const shown = ops.detectCleanupCandidates(index, { now: NOW_MS })
      .map((c) => [c.competition.id, new Date(c.changedAt).toISOString()]);
    expect(shown).toEqual([['damaged', daysAgo(60)], ['fine', daysAgo(50)]]);
  });
});

describe('deleteCandidates — bulk delete with progress and partial failure', () => {
  it('continues past a failure and returns exactly what was not deleted', async () => {
    const candidates = ['a', 'b', 'c'].map((id) => ({ competition: entry(id, 60, 50), reason: 'age' }));
    const deleted = [];
    const progress = [];
    const { failed, spared } = await ops.deleteCandidates(
      candidates,
      async ({ competition: { id } }) => {
        if (id === 'b') throw new Error('locked');
        deleted.push(id);
      },
      (candidate, position) => progress.push([candidate.competition.id, position]),
    );
    expect(deleted).toEqual(['a', 'c']);
    expect(failed.map((c) => c.competition.id)).toEqual(['b']);
    expect(spared).toEqual([]);
    expect(progress).toEqual([['a', 1], ['b', 2], ['c', 3]]);
  });

  // Review of PR #151, finding F4, 2026-12-23: a competition spared because it
  // had been edited was offered for a retry that could never succeed.
  it('reports a refused competition apart from a failed one', async () => {
    const candidates = ['locked', 'edited'].map((id) => ({ competition: entry(id, 60, 50), reason: 'age' }));
    const { failed, spared } = await ops.deleteCandidates(candidates, async ({ competition: { id } }) => {
      if (id === 'edited') throw new ops.CandidateSparedError(id);
      throw new Error('locked');
    });
    expect(failed.map((c) => c.competition.id)).toEqual(['locked']);
    expect(spared.map((c) => c.competition.id)).toEqual(['edited']);
  });
});
