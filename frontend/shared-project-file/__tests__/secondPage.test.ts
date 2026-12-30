/**
 * A second page loads the list while the first one is writing a competition into an
 * empty storage. An empty list is rebuilt from the folders. The rebuild leaves out what is
 * noted as unfinished, but a tab left open since before 2026-12-29 does not know that and
 * takes it in. This was then reported as opened after a cancel, and stayed in the list
 * for good (review of 2026-12-29).
 */
import { loadCompetitionsIndex, saveCompetitionsIndex } from '@airq/competitions';
import type { SafeReadStorage } from '@airq/shared-storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanUpInterruptedOpenings, defaultLocks, openProject, type CheckedProject, type OpenProjectOptions } from '../src/index';
import { allFiles, BACKENDS, competitionFiles, type Backend } from './support/backends';
import { rally, store } from './support/competitions';
import { as, check, noLocks, OPENED_AT, save } from './support/results';

const NOTE = 'opening-projects.json';
const options: OpenProjectOptions = { fallbackName: 'Soutěž', now: OPENED_AT };

/** Load the list the way every page does it. */
async function loadList(storage: SafeReadStorage) {
  const { root } = await storage.init();
  const competitionsDir = await storage.getDirectoryHandle(root, 'competitions', { create: true });
  return (await loadCompetitionsIndex(storage, { root, competitionsDir })).index.competitions;
}

/** The storage with `before` awaited ahead of each photo, numbered from 1, and of each JSON file by name. */
function interrupted(storage: SafeReadStorage, before: (step: number | string) => Promise<void> | void): SafeReadStorage {
  let photos = 0;
  return new Proxy(storage, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      return async (...args: unknown[]) => {
        if (key === 'savePhotoFile') await before(++photos);
        if (key === 'writeJSON') await before(String(args[1]));
        return value.apply(target, args);
      };
    },
  });
}

describe.each(BACKENDS)('another page loads the list during the writing on $name', ({ create }) => {
  let backend: Backend;
  let storage: SafeReadStorage;
  let project: CheckedProject;

  beforeEach(async () => {
    const source = create();
    await store(source.storage, rally());
    // In memory: the file refers to photos of a storage that is gone in a moment.
    const { file } = await save(source.storage, rally().entry.id);
    project = await check(new Blob([await file.arrayBuffer()]));
    source.dispose();
    backend = create();
    storage = backend.storage;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { backend.dispose(); vi.restoreAllMocks(); });

  /** What the older page does with an empty list: every folder becomes an entry. */
  const takeIn = async () => {
    const { root } = await storage.init();
    const competitionsDir = await storage.getDirectoryHandle(root, 'competitions', { create: true });
    const [{ name: id }] = await storage.listDirectory(competitionsDir);
    const at = OPENED_AT.toISOString();
    await saveCompetitionsIndex(storage, { root, competitionsDir }, {
      competitions: [{ id, name: id, createdAt: at, lastModified: at, photoCount: 0, isActive: true }],
      activeCompetitionId: id,
      version: 1,
    });
  };

  it('a page of this version never lists a competition that is not whole', async () => {
    const seen: number[] = [];
    const slow = interrupted(storage, async (step) => {
      if (!String(step).startsWith('competitions-index') && step !== NOTE) seen.push((await loadList(storage)).length);
    });
    const { competition } = as(await openProject(slow, project, options), 'opened');
    expect(seen.length).toBeGreaterThan(8);
    expect(new Set(seen)).toEqual(new Set([0]));
    expect(await loadList(storage)).toEqual([competition]);
  });

  it('a lost list does not cost a finished competition whose note has stayed', async () => {
    const { competition: { id } } = as(await openProject(storage, project, options), 'opened');
    const { root } = await storage.init();
    await storage.writeJSON(root, NOTE, { ids: [id] });
    await storage.writeJSON(root, 'competitions-index.json', { competitions: [], activeCompetitionId: null, version: 1 });
    expect(await cleanUpInterruptedOpenings(storage)).toBe(0);
    expect(await loadList(storage)).toMatchObject([{ id }]);
    expect(await cleanUpInterruptedOpenings(storage)).toBe(0);
    expect((await allFiles(storage))[NOTE]).toEqual({ ids: [] });
  });

  /** No competition is listed, and none of its files is left. */
  async function expectNothingLeft(noted: number) {
    expect(await loadList(storage)).toEqual([]);
    const files = await allFiles(storage);
    expect(Object.keys(files).filter((name) => name.startsWith('competitions/'))).toEqual([]);
    expect(files[NOTE]).toMatchObject({ ids: { length: noted } });
  }

  it.each([4, 'session.json'])('a cancel is a cancel, and nothing stays (at %s)', async (at) => {
    const controller = new AbortController();
    const slow = interrupted(storage, async (step) => {
      if (step !== at) return;
      await takeIn();
      controller.abort();
    });
    expect(await openProject(slow, project, { ...options, signal: controller.signal })).toEqual({ status: 'cancelled', cleanedUp: true });
    await expectNothingLeft(0);
  });

  it('a full disk is a full disk', async () => {
    const slow = interrupted(storage, async (step) => {
      if (step === 3) await takeIn();
      if (step === 5) throw new DOMException('full', 'QuotaExceededError');
    });
    expect(await openProject(slow, project, options)).toMatchObject({ status: 'not-enough-space', cleanedUp: true });
    await expectNothingLeft(0);
  });

  it('when it goes through, the list has the finished one, once and under its name', async () => {
    const slow = interrupted(storage, async (step) => { if (step === 3) await takeIn(); });
    const { competition } = as(await openProject(slow, project, options), 'opened');
    expect(await loadList(storage)).toEqual([competition]);
    expect(competition).toMatchObject({ name: rally().entry.name, discipline: 'rally', photoCount: 2 });
  });

  it('a failed list does not count as written because the other page had put it there', async () => {
    let failing = false;
    const slow = interrupted(storage, async (step) => {
      if (step === 3) await takeIn();
      if (step === 'session.json') failing = true;
      if (step === 'competitions-index.json' && failing) { failing = false; throw new Error('EIO'); }
    });
    expect(await openProject(slow, project, options)).toMatchObject({ status: 'write-failed', cleanedUp: true });
    await expectNothingLeft(0);
  });

  /** Open until `at`, let the other page take the folder in, and then lose the first page. */
  async function crash(at: number | string): Promise<string> {
    let gone = false;
    const dying = new Proxy(interrupted(storage, async (step) => {
      if (step !== at) return;
      await takeIn();
      gone = true;
    }), {
      get(target, key) {
        const value: unknown = Reflect.get(target, key);
        return typeof value !== 'function' ? value : async (...args: unknown[]) => {
          if (gone) throw new Error('gone');
          const result: unknown = await value(...args);
          if (gone) throw new Error('gone');
          return result;
        };
      },
    });
    expect(await openProject(dying, project, options)).toMatchObject({ status: 'write-failed', cleanedUp: false });
    const [{ id }] = await loadList(storage);
    return id;
  }

  it('what a crash left is removed at the next start, although it is listed', async () => {
    await crash(4);
    expect(await cleanUpInterruptedOpenings(storage)).toBe(1);
    await expectNothingLeft(0);
    expect(await cleanUpInterruptedOpenings(storage)).toBe(0);
  });

  it('an entry that could not be removed is tried again at the next start', async () => {
    await crash(4);
    const broken = interrupted(storage, (step) => { if (step === 'competitions-index.json') throw new Error('EIO'); });
    expect(await cleanUpInterruptedOpenings(broken)).toBe(0);
    expect((await allFiles(storage))[NOTE]).toMatchObject({ ids: { length: 1 } });
    expect(await cleanUpInterruptedOpenings(storage)).toBe(1);
    await expectNothingLeft(0);
  });

  it('work somebody has meanwhile done in it on the map is kept', async () => {
    const id = await crash(6);
    const { root } = await storage.init();
    const dir = await storage.getDirectoryHandle(await storage.getDirectoryHandle(root, 'competitions'), id);
    const map = await storage.getDirectoryHandle(dir, 'corridors', { create: true });
    await storage.writeJSON(map, 'session.json', { ...rally().map, version: 2 });
    const before = await competitionFiles(storage, id);
    expect(await cleanUpInterruptedOpenings(storage)).toBe(0);
    expect(await competitionFiles(storage, id)).toEqual(before);
    expect(await loadList(storage)).toMatchObject([{ id }]);
    expect((await allFiles(storage))[NOTE]).toEqual({ ids: [] });
  });

  it('the clean-up of the other page neither waits for the first one nor touches its files', async () => {
    let removed: number | undefined;
    const held: string[] = [];
    // One lock for each competition, as in the browser; it is free only when nobody has it.
    const locks = {
      ...noLocks,
      withCompetition: async <T>(id: string, run: () => Promise<T>) => {
        held.push(id);
        try { return await run(); } finally { held.splice(held.indexOf(id), 1); }
      },
      tryCompetition: async (id: string, run: () => Promise<void>) => {
        if (held.includes(id)) return false;
        await run();
        return true;
      },
    };
    const slow = interrupted(storage, async (step) => {
      // Before the first photo as well: the note is there from the beginning.
      if (step === 1 || step === 5) removed = await cleanUpInterruptedOpenings(storage, { locks });
    });
    as(await openProject(slow, project, { ...options, locks }), 'opened');
    expect(removed).toBe(0);
    expect(Object.keys(await allFiles(storage)).filter((name) => name.includes('/photos/'))).toHaveLength(7);
  });
});

describe('the lock that waits only a moment', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('is the one the apps save and delete a competition under', async () => {
    const names: string[] = [];
    let free = true;
    /** Web Locks with a single lock, which is free or not. */
    const request = async (name: string, ...rest: unknown[]) => {
      names.push(name);
      const { signal } = rest[0] as { signal?: AbortSignal };
      if (!free) await new Promise((_resolve, reject) => signal!.addEventListener('abort', () => reject(signal!.reason)));
      return (rest.at(-1) as () => unknown)();
    };
    vi.stubGlobal('navigator', { locks: { request } });
    const run = vi.fn(async () => {});
    expect(await defaultLocks.tryCompetition('c1', run)).toBe(true);
    await defaultLocks.withCompetition('c1', run);
    expect(run).toHaveBeenCalledTimes(2);
    free = false;
    expect(await defaultLocks.tryCompetition('c1', run)).toBe(false);
    expect(run).toHaveBeenCalledTimes(2);
    expect(new Set(names).size).toBe(1);
    // A failure of the work itself is not mistaken for a lock that was not free.
    free = true;
    await expect(defaultLocks.tryCompetition('c1', async () => { throw new Error('disk'); })).rejects.toThrow('disk');
  });

  it('simply runs where the browser has none', async () => {
    vi.stubGlobal('navigator', {});
    const run = vi.fn(async () => {});
    expect(await defaultLocks.tryCompetition('c1', run)).toBe(true);
    expect(run).toHaveBeenCalledOnce();
  });
});
