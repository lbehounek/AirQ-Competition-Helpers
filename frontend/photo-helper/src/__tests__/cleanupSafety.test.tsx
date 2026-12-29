import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DirectoryHandle } from '@airq/shared-storage';
import { competitionService } from '../services/competitionService';
import type { CompetitionMetadata, CompetitionsIndex } from '../types/competition';
import { resetCompetitionServiceCaches } from './support/testHelpers';
import { InMemoryStorage } from './support/inMemoryStorage';

// Regressions, 2026-12-23: STO-13 / LPH-13 / UX-06 / PAR-PH-N08 (clean-up offered
// the OPEN competition, by creation date) and PAR-PH-04 / ARC-05 / PAR-MC-N05 /
// SEC-N10 / STO-14 (emptied folders of deleted competitions came back as ghost
// entries).
//
// The editor's clean-up dialog is gone since 2026-12-28 (competitions are managed
// on the start page only); these are the rules of the storage service under it.
// "Was it deleted" is read from the stored files of an in-memory storage.

// Slow on a loaded machine; a slow run is not a failure.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });

let storageMock: InMemoryStorage;

vi.mock('@airq/shared-storage', async () => {
  const actual = await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage');
  return {
    ...actual,
    initStorage: vi.fn(async () => storageMock),
    getStorage: vi.fn(() => storageMock),
  };
});

const ROOT = { path: '/' } as DirectoryHandle;
const INDEX_FILE = 'competitions-index.json';
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();

const emptySets = () => ({ set1: { title: '', photos: [] }, set2: { title: '', photos: [] } });

/** Write one competition folder; returns its index entry. Ages are in days. */
async function seed(id: string, created: number, changed: number): Promise<CompetitionMetadata> {
  const competitions = await storageMock.getDirectoryHandle(ROOT, 'competitions', { create: true });
  const dir = await storageMock.getDirectoryHandle(competitions, id, { create: true });
  await storageMock.getDirectoryHandle(dir, 'photos', { create: true });
  await storageMock.writeJSON(dir, 'session.json', {
    id: `session-${id}`,
    version: 1,
    createdAt: daysAgo(created),
    updatedAt: daysAgo(changed),
    mode: 'track',
    competition_name: `Name ${id}`,
    sets: emptySets(),
    setsTrack: emptySets(),
    setsTurning: emptySets(),
  });
  return {
    id,
    name: `Name ${id}`,
    createdAt: daysAgo(created),
    lastModified: daysAgo(changed),
    photoCount: 0,
    isActive: false,
  };
}

const writeIndex = (competitions: CompetitionMetadata[], activeCompetitionId: string | null) =>
  storageMock.writeJSON(ROOT, INDEX_FILE, { competitions, activeCompetitionId, version: 1 });

const storedIds = async () =>
  (await storageMock.readJSON<CompetitionsIndex>(ROOT, INDEX_FILE))!.competitions.map((c) => c.id);

const hasSession = async (id: string) =>
  (await storageMock.readJSON({ path: `/competitions/${id}` } as DirectoryHandle, 'session.json')) !== null;

beforeEach(() => {
  storageMock = new InMemoryStorage();
  resetCompetitionServiceCaches(competitionService);
});

afterEach(async () => {
  await competitionService.flushPendingWrites();
  vi.restoreAllMocks();
});

describe('competitionService.performCleanup', () => {
  it('lists by the last change, not by the creation date', async () => {
    await writeIndex([await seed('comp-open', 5, 1), await seed('comp-early', 60, 2)], 'comp-open');
    expect(await competitionService.detectCleanupCandidates()).toEqual([]);
  });

  it('refuses the open and the active competition even when asked to delete them', async () => {
    const [open, active, old] = [
      await seed('comp-open', 60, 60),
      await seed('comp-active', 60, 60),
      await seed('comp-old', 60, 60),
    ];
    await writeIndex([open, active, old], 'comp-active');
    vi.spyOn(console, 'error').mockImplementation(() => {});

    // Reachable with a second tab: it can switch the active competition while
    // this tab still shows the dialog.
    const { failed, spared } = await competitionService.performCleanup(
      [open, active, old].map((competition) => ({ competition, changedAt: Date.parse(competition.lastModified), reason: 'age' as const })),
      'comp-open',
    );
    expect(await storedIds()).toEqual(['comp-open', 'comp-active']);
    expect(await hasSession('comp-open')).toBe(true);
    expect(spared.map((c) => c.competition.id)).toEqual(['comp-open', 'comp-active']);
    expect(failed).toEqual([]);
  });

  // Review of the clean-up change, 2026-12-23: the list is as old as the open
  // dialog, and a second tab may have worked on a listed competition since.
  it('spares a competition edited since it was listed, deletes the untouched one', async () => {
    const [open, edited, routed, old] = [
      await seed('comp-open', 1, 1),
      await seed('comp-edited', 60, 60),
      await seed('comp-routed', 60, 50),
      await seed('comp-old', 60, 45),
    ];
    await writeIndex([open, edited, routed, old], 'comp-open');
    const listed = await competitionService.detectCleanupCandidates();
    expect(listed.map((c) => c.competition.id)).toEqual(['comp-edited', 'comp-routed', 'comp-old']);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    // The other tab: photos of one, only the route (never in the index) of the other.
    await writeIndex([open, { ...edited, lastModified: daysAgo(0) }, routed, old], 'comp-open');
    const corridors = await storageMock.getDirectoryHandle(
      { path: '/competitions/comp-routed' } as DirectoryHandle, 'corridors', { create: true },
    );
    await storageMock.writeJSON(corridors, 'session.json', { updatedAt: daysAgo(0) });

    const { failed, spared } = await competitionService.performCleanup(listed, 'comp-open');
    expect(await storedIds()).toEqual(['comp-open', 'comp-edited', 'comp-routed']);
    expect(await hasSession('comp-edited')).toBe(true);
    expect(await hasSession('comp-routed')).toBe(true);
    expect(spared.map((c) => c.competition.id)).toEqual(['comp-edited', 'comp-routed']);
    expect(failed).toEqual([]);
  });
});

describe('a delete the browser did not finish', () => {
  // Review of PR #151, finding F1, 2026-12-23: OPFS `clearDirectory` swallows a
  // locked file and resolves, so the entry was dropped and the clean-up reported
  // success while the photos kept taking up space with nothing pointing at them.
  it('keeps the entry and names the competition when files are left behind', async () => {
    await writeIndex(
      [await seed('comp-open', 1, 1), await seed('comp-stuck', 60, 60), await seed('comp-old', 60, 50)],
      'comp-open',
    );
    const realClear = storageMock.clearDirectory.bind(storageMock);
    let stuck = true;
    vi.spyOn(storageMock, 'clearDirectory').mockImplementation(async (dir) => {
      if (stuck && dir.path.endsWith('comp-stuck')) return; // resolves, removes nothing
      await realClear(dir);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const listed = await competitionService.detectCleanupCandidates();
    const first = await competitionService.performCleanup(listed, 'comp-open');
    expect(first.failed.map((c) => c.competition.id)).toEqual(['comp-stuck']);
    expect(first.spared).toEqual([]);
    expect((await storedIds()).sort()).toEqual(['comp-open', 'comp-stuck']);

    // Once the lock is gone, a retry with what failed finishes the job.
    stuck = false;
    expect(await competitionService.performCleanup(first.failed, 'comp-open')).toEqual({ failed: [], spared: [] });
    expect(await storedIds()).toEqual(['comp-open']);
    expect(await hasSession('comp-stuck')).toBe(false);
  });
});

describe('rebuilding the competitions index', () => {
  it('skips the empty folders deletion leaves behind', async () => {
    await writeIndex([await seed('comp-a', 5, 5), await seed('comp-b', 4, 4)], 'comp-b');
    await competitionService.deleteCompetition('comp-a');
    await competitionService.deleteCompetition('comp-b');

    const index = await competitionService.getCompetitionsIndex();
    expect(index.competitions).toEqual([]);
    expect(index.activeCompetitionId).toBeNull();
  });

  it('still recovers competitions with a session when the index is lost', async () => {
    await seed('comp-real', 5, 5);
    const competitions = await storageMock.getDirectoryHandle(ROOT, 'competitions');
    await storageMock.getDirectoryHandle(competitions, 'comp-ghost', { create: true });

    const index = await competitionService.getCompetitionsIndex();
    expect(index.competitions.map((c) => [c.id, c.name])).toEqual([['comp-real', 'Name comp-real']]);
  });

  // Review of the clean-up change, 2026-12-23: a damaged session.json made the
  // whole competition vanish from the rebuilt index, so its photos could be
  // neither reached nor deleted.
  it('keeps a competition whose session is unreadable but whose files are there', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await seed('comp-real', 5, 5);
    const all = await storageMock.getDirectoryHandle(ROOT, 'competitions');
    const torn = await storageMock.getDirectoryHandle(all, 'comp-torn', { create: true });
    const photos = await storageMock.getDirectoryHandle(torn, 'photos', { create: true });
    await storageMock.savePhotoFile(photos, 'photo-1', new File(['x'], 'photo-1'));
    // Only a route left, no photos at all.
    const routeOnly = await storageMock.getDirectoryHandle(all, 'comp-route', { create: true });
    const corridors = await storageMock.getDirectoryHandle(routeOnly, 'corridors', { create: true });
    await storageMock.writeJSON(corridors, 'session.json', { updatedAt: daysAgo(3) });
    // Folders without a single file are what a deletion leaves behind.
    const ghost = await storageMock.getDirectoryHandle(all, 'comp-ghost', { create: true });
    await storageMock.getDirectoryHandle(ghost, 'photos', { create: true });

    const index = await competitionService.getCompetitionsIndex();
    expect(index.competitions.map((c) => [c.id, c.name, c.photoCount]).sort()).toEqual([
      ['comp-real', 'Name comp-real', 0],
      ['comp-route', 'comp-route', 0],
      ['comp-torn', 'comp-torn', 1],
    ]);
    // For showing on the start page only (2026-12-29): stored, it would go stale.
    expect(index.competitions.some((c) => 'photosRead' in c)).toBe(false);
    // The editor cannot open an unreadable one, so it must not become active.
    expect(index.activeCompetitionId).toBe('comp-real');
    expect(index.competitions.filter((c) => c.isActive).map((c) => c.id)).toEqual(['comp-real']);

    // And it can be got rid of, which is what frees the space.
    await competitionService.deleteCompetition('comp-torn');
    expect(await storageMock.listDirectory(torn)).toEqual([]);
    expect(await storedIds()).not.toContain('comp-torn');
  });
});
