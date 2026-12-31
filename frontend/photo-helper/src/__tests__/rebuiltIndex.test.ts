import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import type { DirectoryHandle } from '@airq/shared-storage';
import { competitionService } from '../services/competitionService';
import type { CompetitionMetadata } from '../types/competition';
import { resetCompetitionServiceCaches } from './support/testHelpers';
import { InMemoryStorage } from './support/inMemoryStorage';

// Regressions, 2026-12-23: PAR-PH-04 / ARC-05 / PAR-MC-N05 / SEC-N10 / STO-14
// (emptied folders of deleted competitions came back as ghost entries). The rules
// are those of `@airq/competitions` since 2026-12-29; this is the editor using them.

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

beforeEach(() => {
  storageMock = new InMemoryStorage();
  resetCompetitionServiceCaches(competitionService);
});

afterEach(async () => {
  await competitionService.flushPendingWrites();
  vi.restoreAllMocks();
});

describe('rebuilding the competitions index', () => {
  it('skips the empty folders deletion leaves behind', async () => {
    for (const id of ['comp-a', 'comp-b']) {
      await seed(id, 5, 5);
      await storageMock.clearDirectory({ path: `/competitions/${id}` } as DirectoryHandle);
    }
    await writeIndex([], null);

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
    // The time in the name is the only date such a folder has.
    const torn = 'comp-1700000000000-torn';
    const route = 'comp-1700000000001-route';
    const tornDir = await storageMock.getDirectoryHandle(all, torn, { create: true });
    const photos = await storageMock.getDirectoryHandle(tornDir, 'photos', { create: true });
    await storageMock.savePhotoFile(photos, 'photo-1', new File(['x'], 'photo-1'));
    // Only a route left, no photos at all.
    const routeOnly = await storageMock.getDirectoryHandle(all, route, { create: true });
    const corridors = await storageMock.getDirectoryHandle(routeOnly, 'corridors', { create: true });
    await storageMock.writeJSON(corridors, 'session.json', { updatedAt: daysAgo(3), geojson: {} });
    // Folders without a single file are what a deletion leaves behind.
    const ghost = await storageMock.getDirectoryHandle(all, 'comp-ghost', { create: true });
    await storageMock.getDirectoryHandle(ghost, 'photos', { create: true });

    const index = await competitionService.getCompetitionsIndex();
    expect(index.competitions.map((c) => [c.id, c.name]).sort()).toEqual([
      [route, route],
      ['comp-real', 'Name comp-real'],
      [torn, torn],
    ].sort());
    // The editor cannot open an unreadable one, so the good one is active.
    expect(index.activeCompetitionId).toBe('comp-real');
    expect(index.competitions.filter((c) => c.isActive).map((c) => c.id)).toEqual(['comp-real']);
  });
});
