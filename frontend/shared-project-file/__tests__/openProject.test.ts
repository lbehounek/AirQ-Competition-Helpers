/** What happens when opening does not go through. The data that was there must survive all of it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SafeReadStorage } from '@airq/shared-storage';
import {
  cleanUpInterruptedOpenings,
  openProject,
  storedList,
  type CheckedProject,
  type OpenProjectOptions,
  type ProjectLocks,
} from '../src/index';
import { listZip, zipEntryBlob } from '../src/zipReader';
import { archive } from './support/archives';
import { allFiles, BACKENDS, watched, type Backend } from './support/backends';
import { precision, rally, store } from './support/competitions';
import { as, check, OPENED_AT, save } from './support/results';

const NOTE = 'opening-projects.json';
const options: OpenProjectOptions = { fallbackName: 'Soutěž', now: OPENED_AT };

describe.each(BACKENDS)('opening on $name', ({ create }) => {
  let backend: Backend;
  let storage: SafeReadStorage;
  let project: CheckedProject;
  let before: Record<string, unknown>;

  beforeEach(async () => {
    backend = create();
    storage = backend.storage;
    await store(storage, rally(), precision());
    project = await check((await save(storage, rally().entry.id)).file);
    before = await allFiles(storage);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { backend.dispose(); vi.restoreAllMocks(); });

  /** Everything stored except the note about openings in progress. */
  const stored = async () => {
    const { [NOTE]: note, ...files } = await allFiles(storage);
    return { files, noted: (note as { ids: string[] } | undefined)?.ids ?? [] };
  };

  /** How many steps change something when all goes well. */
  async function countSteps(): Promise<number> {
    let steps = 0;
    as(await openProject(watched(storage, (step) => { steps = step; }), project, options), 'opened');
    return steps;
  }

  /** Go back to the state before, for the next round of a loop. */
  async function reset() {
    backend.dispose();
    backend = create();
    storage = backend.storage;
    await store(storage, rally(), precision());
  }

  it('a failure at any step leaves everything as it was', async () => {
    const steps = await countSteps();
    expect(steps).toBeGreaterThan(15);
    const outcomes = new Set<string>();
    for (let failAt = 1; failAt <= steps; failAt++) {
      await reset();
      let failed = '';
      const result = await openProject(watched(storage, (step, method, args) => {
        if (step === failAt) {
          failed = `${method} ${String(args[1])}`;
          throw new Error('EIO: broken disk');
        }
      }), project, options);
      // Only these two may fail without harm: the competition is in the list by then.
      if (result.status === 'opened') {
        expect(['writeJSON competitions-index.bak.json', `writeJSON ${NOTE}`]).toContain(failed);
        continue;
      }
      outcomes.add(result.status);
      const { files, noted } = await stored();
      expect(files, `step ${failAt}: ${failed}`).toEqual(before);
      if (result.status === 'write-failed') expect(result).toMatchObject({ cleanedUp: true, message: expect.stringContaining('EIO') });
      expect(noted).toEqual([]);
    }
    expect([...outcomes].sort()).toEqual(['list-unavailable', 'write-failed']);
  });

  it('a cancel at any step leaves everything as it was, until the list is written', async () => {
    const steps = await countSteps();
    let cancelled = 0;
    for (let stopAt = 1; stopAt <= steps; stopAt++) {
      await reset();
      const controller = new AbortController();
      let step = '';
      const result = await openProject(watched(storage, (n, method, args) => {
        if (n === stopAt) { step = `${method} ${String(args[1])}`; controller.abort(); }
      }), project, { ...options, signal: controller.signal });
      if (result.status === 'opened') {
        // Too late to cancel: whatever comes from now on belongs to the list.
        expect(stopAt).toBeGreaterThan(cancelled);
        continue;
      }
      expect(result, step).toEqual({ status: 'cancelled', cleanedUp: true });
      cancelled = stopAt;
      expect(await stored()).toEqual({ files: before, noted: [] });
    }
    expect(cancelled).toBeGreaterThan(12);
  });

  it('a crash at any step is cleaned up at the next start', async () => {
    const steps = await countSteps();
    for (let crashAt = 1; crashAt <= steps; crashAt++) {
      await reset();
      let crashed = false;
      // After the crash nothing works any more, the clean-up of the opening included.
      const dying = watched(storage, (step) => { if (step >= crashAt) { crashed = true; throw new Error('gone'); } });
      const dead = new Proxy(dying, {
        get(target, key) {
          const value: unknown = Reflect.get(target, key);
          return typeof value !== 'function' ? value : async (...args: unknown[]) => {
            if (crashed) throw new Error('gone');
            return value(...args);
          };
        },
      });
      const result = await openProject(dead, project, options);
      if (result.status === 'write-failed' && !result.cleanedUp) expect((await stored()).noted).toHaveLength(1);

      const removed = await cleanUpInterruptedOpenings(storage);
      const { files, noted } = await stored();
      expect(noted).toEqual([]);
      const listed = (files['competitions-index.json'] as { competitions: unknown[] }).competitions.length;
      if (listed === 2) expect(files, `step ${crashAt}`).toEqual(before);
      else expect(removed).toBe(0); // finished before the crash, so it stays
      expect(await cleanUpInterruptedOpenings(storage)).toBe(0);
    }
  });

  it('says when files stayed behind, and removes them at the next start', async () => {
    // The browser's storage does not report a file it could not delete.
    const broken = watched(storage, (_step, _method, args) => { if (args[1] === 'corridors') throw new Error('EIO'); });
    const stuck = new Proxy(broken, {
      get: (target, key) => (key === 'clearDirectory' ? async () => {} : Reflect.get(target, key)),
    });
    expect(await openProject(stuck, project, options)).toMatchObject({ status: 'write-failed', cleanedUp: false });
    expect((await stored()).noted).toHaveLength(1);
    expect(await cleanUpInterruptedOpenings(storage)).toBe(1);
    expect(await stored()).toEqual({ files: before, noted: [] });
  });

  it('asks about missing photos before writing anything', async () => {
    const saved = await save(storage, rally().entry.id);
    const entries = await listZip(saved.file);
    const without = archive(await Promise.all(entries.filter((e) => !e.name.includes('pm-1111')).map(async (e) => ({
      name: e.name, data: new Uint8Array(await (await zipEntryBlob(saved.file, e)).arrayBuffer()),
    }))));
    const incomplete = await check(without);
    const problem = { photoId: 'pm-11111111-2222-3333-4444-555555555555', filename: 'pm-11111111-2222-3333-4444-555555555555.JPG', reason: 'missing' };
    expect(await openProject(storage, incomplete, options)).toEqual({ status: 'photos-missing', photoProblems: [problem] });
    expect(await allFiles(storage)).toEqual(before);

    const { competition, photoProblems } = as(await openProject(storage, incomplete, { ...options, acceptMissingPhotos: true }), 'opened');
    expect(photoProblems).toEqual([problem]);
    const { files } = await stored();
    // The photo keeps its place on the sheet; the apps show it as missing.
    expect(files).not.toHaveProperty([`competitions/${competition.id}/photos/${problem.photoId}`]);
    expect(JSON.stringify(files[`competitions/${competition.id}/session.json`])).toContain(problem.photoId);
  });

  it('knows beforehand that there is not enough space', async () => {
    const small = watched(storage, () => { throw new Error('nothing may be written'); }, { usage: 900, quota: 1000 });
    const list = storedList(storage, { withCompetition: (_id, run) => run(), withList: (run) => run() });
    const result = as(await openProject(small, project, { ...options, list }), 'not-enough-space');
    expect(result).toMatchObject({ freeBytes: 100, cleanedUp: true });
    expect(result.neededBytes).toBeGreaterThan(project.totalBytes);
    expect(await allFiles(storage)).toEqual(before);
  });

  it.each([
    ['the browser', () => new DOMException('full', 'QuotaExceededError')],
    ['Windows', () => new Error("Error invoking remote method 'savePhoto': Error: ENOSPC: no space left on device, write")],
  ])('finds out while writing, as %s says it', async (_name, error) => {
    let photos = 0;
    const full = watched(storage, (_step, method) => { if (method === 'savePhotoFile' && ++photos === 3) throw error(); }, { usage: null, quota: null });
    expect(await openProject(full, project, options)).toMatchObject({ status: 'not-enough-space', freeBytes: null, cleanedUp: true });
    expect((await stored()).files).toEqual(before);
  });

  it('writes nothing when the list cannot be read', async () => {
    const list = { load: async () => { throw new Error('locked'); }, add: vi.fn() };
    expect(await openProject(storage, project, { ...options, list })).toEqual({ status: 'list-unavailable', message: 'locked' });
    expect(list.add).not.toHaveBeenCalled();
    expect(await allFiles(storage)).toEqual(before);
  });

  it('keeps a competition whose entry was written although the list reported a failure', async () => {
    const locks: ProjectLocks = { withCompetition: (_id, run) => run(), withList: (run) => run() };
    const real = storedList(storage, locks);
    const list = { load: real.load, add: async (entry: Parameters<typeof real.add>[0]) => { await real.add(entry); throw new Error('no answer'); } };
    const { competition } = as(await openProject(storage, project, { ...options, list }), 'opened');
    const { files, noted } = await stored();
    expect(files).toHaveProperty([`competitions/${competition.id}/session.json`]);
    expect(noted).toEqual([]);
  });

  it('locks the new competition for the whole writing, the list inside it, and never two of a kind', async () => {
    const held: string[] = [];
    const log: string[] = [];
    const hold = async <T>(name: string, run: () => Promise<T>) => {
      expect(held.map((h) => h.split(' ')[0])).not.toContain(name.split(' ')[0]);
      if (name.startsWith('competition')) expect(held).toEqual([]);
      held.push(name);
      log.push(name.split(' ')[0]);
      try { return await run(); } finally { held.pop(); }
    };
    const locks: ProjectLocks = { withCompetition: (id, run) => hold(`competition ${id}`, run), withList: (run) => hold('list', run) };
    const seen = watched(storage, (_step, _method, args) => {
      const target = String(args[1]);
      if (target.startsWith('competitions-index') || target === NOTE) expect(held.at(-1)).toBe('list');
      else if (target !== 'competitions') expect(held[0]).toMatch(/^competition comp-/);
    });
    as(await openProject(seen, project, { ...options, locks }), 'opened');
    // Read the list, note, write (with the list at its end), forget the note.
    expect(log).toEqual(['list', 'list', 'competition', 'list', 'list']);
    expect(held).toEqual([]);
  });

  it('counts progress up to the end', async () => {
    const seen: string[] = [];
    as(await openProject(storage, project, { ...options, onProgress: ({ phase, done, total }) => seen.push(`${phase} ${done}/${total}`) }), 'opened');
    expect(seen).toEqual(Array.from({ length: 8 }, (_, done) => `writing ${done}/7`));
  });
});

describe.each(BACKENDS)('cleaning up on $name', ({ create }) => {
  let backend: Backend;
  beforeEach(() => { backend = create(); vi.spyOn(console, 'warn').mockImplementation(() => {}); });
  afterEach(() => { backend.dispose(); vi.restoreAllMocks(); });

  const note = async (content: unknown) => backend.storage.writeJSON((await backend.storage.init()).root, NOTE, content);

  it('writes nothing when there is nothing to do', async () => {
    const storage = watched(backend.storage, () => { throw new Error('no writing'); });
    expect(await cleanUpInterruptedOpenings(storage)).toBe(0);
    expect(console.warn).not.toHaveBeenCalled();
  });

  it('never deletes a listed competition, nor anything when the list is unreadable', async () => {
    await store(backend.storage, rally());
    const before = await allFiles(backend.storage);
    await note({ ids: [rally().entry.id] });
    expect(await cleanUpInterruptedOpenings(backend.storage)).toBe(0);
    expect(await allFiles(backend.storage)).toEqual({ ...before, [NOTE]: { ids: [] } });

    await note({ ids: [rally().entry.id] });
    await backend.storage.writeJSON((await backend.storage.init()).root, 'competitions-index.json', 'nonsense');
    expect(await cleanUpInterruptedOpenings(backend.storage)).toBe(0);
    const files = await allFiles(backend.storage);
    expect(files[NOTE]).toEqual({ ids: [rally().entry.id] }); // tried again next time
    expect(files).toHaveProperty([`competitions/${rally().entry.id}/session.json`]);
  });

  it('ignores a damaged note and ids that are not ours', async () => {
    await store(backend.storage, rally());
    const before = await allFiles(backend.storage);
    for (const content of ['x', null, { ids: 'x' }, { ids: ['..', '', 'sessions', 7, null, 'comp-../..'] }]) {
      await note(content);
      expect(await cleanUpInterruptedOpenings(backend.storage)).toBe(0);
      const { [NOTE]: _note, ...files } = await allFiles(backend.storage);
      expect(files).toEqual(before);
    }
  });
});
