/** What happens when opening does not go through. The data that was there must survive all of it. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SafeReadStorage } from '@airq/shared-storage';
import { FakeBrowser, installLocks } from '../../shared-storage/__tests__/support/fakeBrowser';
import { installOpfs, MemoryDirectory } from '../../shared-storage/__tests__/support/inMemoryOpfs';
import { withSessionLock } from '../../shared-storage/src/competitionFolder';
import { OPFSStorage } from '../../shared-storage/src/opfsStorage';
import {
  cleanUpInterruptedOpenings,
  openProject,
  remoteBytes,
  storedList,
  type CheckedProject,
  type OpenProjectOptions,
  type ProjectLocks,
} from '../src/index';
import { listZip, zipEntryBlob } from '../src/zipReader';
import { archive } from './support/archives';
import { allFiles, BACKENDS, watched, type Backend } from './support/backends';
import { precision, rally, store } from './support/competitions';
import { as, check, noLocks, OPENED_AT, save } from './support/results';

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
    const list = storedList(storage, noLocks);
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
    const list = { load: async () => { throw new Error('locked'); }, add: vi.fn(), remove: vi.fn() };
    expect(await openProject(storage, project, { ...options, list })).toEqual({ status: 'list-unavailable', message: 'locked' });
    expect(list.add).not.toHaveBeenCalled();
    expect(await allFiles(storage)).toEqual(before);
  });

  // Opening changes the list, so unlike the start page it does not go on without its lock.
  it('writes nothing while another tab holds the list, and says so (2026-12-31)', async () => {
    const browser = new FakeBrowser();
    const undo = installLocks(browser.open('start page'));
    void browser.open('hung').locks.request('airq-competitions-index', () => new Promise(() => {}));
    vi.useFakeTimers();
    try {
      const ended = vi.fn();
      void openProject(storage, project, { ...options, locks: undefined }).then(ended);
      await vi.advanceTimersByTimeAsync(11_000);
      expect(ended).toHaveBeenCalledWith(expect.objectContaining({ status: 'list-unavailable', busy: true }));
    } finally {
      vi.useRealTimers();
      undo();
    }
    expect(await allFiles(storage)).toEqual(before);
  });

  it('keeps a competition whose entry was written although the list reported a failure', async () => {
    const real = storedList(storage, noLocks);
    const list = { ...real, add: async (entry: Parameters<typeof real.add>[0]) => { await real.add(entry); throw new Error('no answer'); } };
    const { competition } = as(await openProject(storage, project, { ...options, list }), 'opened');
    const { files, noted } = await stored();
    expect(files).toHaveProperty([`competitions/${competition.id}/session.json`]);
    expect(noted).toEqual([]);
  });

  // Review of 2026-12-29: a cancel while the last step waited came too late without a word,
  // and the page then deleted the competition the user had wanted to keep.
  it('can be cancelled as long as the list waits for its lock, and says when it no longer can', async () => {
    const controller = new AbortController();
    const onLastStep = vi.fn();
    let lists = 0;
    const waiting: ProjectLocks = {
      ...noLocks,
      // The third one adds the entry: before it the list is read and the note written.
      withList: async (run) => { if (++lists === 3) controller.abort(); return run(); },
    };
    const given = { ...options, locks: waiting, signal: controller.signal, onLastStep };
    expect(await openProject(storage, project, given)).toEqual({ status: 'cancelled', cleanedUp: true });
    expect(onLastStep).not.toHaveBeenCalled();
    expect(await stored()).toEqual({ files: before, noted: [] });

    const late = new AbortController();
    // Whoever is told may abort in that very moment; it has no effect any more.
    const result = await openProject(storage, project, { ...options, signal: late.signal, onLastStep: () => late.abort() });
    expect(result.status).toBe('opened');
  });

  // Review of 2026-12-29: the user had saved over the very file they were opening. It was
  // reported as a failure of writing, with a "try again" that could never work.
  it.each([
    ['gone', () => { throw new DOMException('The requested file could not be read', 'NotReadableError'); }],
    ['replaced', (size: number) => new Uint8Array(size)],
  ])('tells a file that is %s since the check from a failure to write', async (_what, read) => {
    const original = new Uint8Array(await project.content.file.slice(0, project.content.file.size).arrayBuffer());
    let isLost = false;
    const file = remoteBytes(original.length, async (from, length) => (isLost ? read(length) : original.slice(from, from + length)));
    const losing = watched(storage, (_step, method) => { if (method === 'savePhotoFile') isLost = true; });
    const lost = { ...project, content: { ...project.content, file } };
    expect(await openProject(losing, lost, options)).toMatchObject({ status: 'unreadable', cleanedUp: true });
    expect(await stored()).toEqual({ files: before, noted: [] });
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
    const locks: ProjectLocks = { ...noLocks, withCompetition: (id, run) => hold(`competition ${id}`, run), withList: (run) => hold('list', run) };
    const seen = watched(storage, (_step, _method, args) => {
      const target = String(args[1]);
      if (target.startsWith('competitions-index') || target === NOTE) expect(held.at(-1)).toBe('list');
      else if (target !== 'competitions') expect(held[0]).toMatch(/^competition comp-/);
    });
    as(await openProject(seen, project, { ...options, locks }), 'opened');
    // Read the list; then under one lock the note, the files and the list; forget the note.
    expect(log).toEqual(['list', 'competition', 'list', 'list', 'list']);
    expect(held).toEqual([]);
  });

  /**
   * 2026-12-30: the free name was looked for before the photos were written and not again
   * when the list was, so two tabs opening one file at once got two competitions of the
   * same name, although the manual promises "(2)".
   */
  describe('while another tab opens the same file', () => {
    /** The other tab is done just before the entry of this one is added: the third use of the list. */
    const withRival = (): ProjectLocks => {
      let lists = 0;
      return {
        ...noLocks,
        withList: async (run) => {
          if (++lists === 3) as(await openProject(storage, project, options), 'opened');
          return run();
        },
      };
    };
    /** Names in the list. Every one is in the session as well, and no other competition has files. */
    const consistentNames = async () => {
      const { files } = await stored();
      const { competitions } = files['competitions-index.json'] as { competitions: Array<{ id: string; name: string }> };
      for (const { id, name } of competitions) expect(files[`competitions/${id}/session.json`]).toMatchObject({ competition_name: name });
      const withFiles = new Set(Object.keys(files).filter((path) => path.startsWith('competitions/')).map((path) => path.split('/')[1]));
      expect([...withFiles].sort()).toEqual(competitions.map((c) => c.id).sort());
      return competitions.map((c) => c.name);
    };
    const both = [rally().entry.name, precision().entry.name];

    it('each gets a name of its own, in the list and in its session', async () => {
      const { competition } = as(await openProject(storage, project, { ...options, locks: withRival() }), 'opened');
      expect(competition.name).toBe(`${rally().entry.name} (3)`);
      expect(await consistentNames()).toEqual([...both, `${rally().entry.name} (2)`, `${rally().entry.name} (3)`]);
    });

    it.each(['a failure', 'a crash', 'a cancel'])('%s at any step leaves only whole competitions', async (what) => {
      let steps = 0;
      as(await openProject(watched(storage, (step) => { steps = step; }), project, { ...options, locks: withRival() }), 'opened');
      const outcomes = new Set<string>();
      for (let at = 1; at <= steps; at++) {
        await reset();
        const controller = new AbortController();
        const result = await openProject(watched(storage, (step) => {
          if (what === 'a cancel') { if (step === at) controller.abort(); }
          else if (what === 'a crash' ? step >= at : step === at) throw new Error('EIO');
        }), project, { ...options, locks: withRival(), signal: controller.signal });
        await cleanUpInterruptedOpenings(storage);
        const names = await consistentNames();
        expect(new Set(names).size, `step ${at}: ${names.join()}`).toBe(names.length);
        outcomes.add(result.status);
      }
      expect(outcomes).toContain(what === 'a cancel' ? 'cancelled' : 'write-failed');
    });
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

// 2026-12-31: a file another tab was just replacing looked missing for a moment. A note left
// behind and one such read of the list emptied the folder of a finished competition.
describe('cleaning up while another tab replaces a file', () => {
  const ID = 'comp-1-a';
  const LIST = 'competitions-index.json';
  const SESSION = `competitions/${ID}/session.json`;
  const MAP = `competitions/${ID}/corridors/session.json`;
  const listOf = (...ids: string[]) => JSON.stringify({ version: 1, activeCompetitionId: ids[0], competitions: ids.map((id) => ({ id, name: 'x', createdAt: '2026-12-01', lastModified: '2026-12-01' })) });
  let opfs: MemoryDirectory;
  let browser: FakeBrowser;
  let undo: Array<() => void>;
  beforeEach(async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    opfs = new MemoryDirectory();
    browser = new FakeBrowser();
    undo = [installOpfs(async () => opfs), installLocks(browser.open('page'))];
    await opfs.putText(NOTE, JSON.stringify({ ids: [ID] }));
  });
  afterEach(() => { undo.forEach((run) => run()); vi.useRealTimers(); vi.restoreAllMocks(); });
  const noted = async () => (JSON.parse((await opfs.text(NOTE))!) as { ids: string[] }).ids;

  it.each([['once', 1, []], ['for good', Infinity, [ID]]])('keeps a finished competition when the list is swapped %s', async (_how, swaps, note) => {
    await opfs.putText(SESSION, '{"a":1}');
    (await opfs.putText(LIST, listOf(ID))).swapsLeft = swaps;
    expect(await cleanUpInterruptedOpenings(new OPFSStorage())).toBe(0);
    expect(await opfs.text(SESSION)).toBe('{"a":1}');
    expect(await noted()).toEqual(note); // not found out: the next start looks again
  });

  it.each([['the session', SESSION, '{"a":1}'], ['the map', MAP, '{"version":1}']])('keeps the files when %s cannot be read', async (_what, path, text) => {
    await opfs.putText(LIST, listOf('comp-2-b'));
    (await opfs.putText(path, text)).swapsLeft = Infinity;
    expect(await cleanUpInterruptedOpenings(new OPFSStorage())).toBe(0);
    expect(await opfs.text(path)).toBe(text);
    expect(await noted()).toEqual([ID]);
  });

  it('keeps a map that is damaged but not empty', async () => {
    await opfs.putText(LIST, listOf('comp-2-b'));
    await opfs.putText(MAP, '{"version":7,"mark');
    expect(await cleanUpInterruptedOpenings(new OPFSStorage())).toBe(0);
    expect(await opfs.text(MAP)).toBe('{"version":7,"mark');
  });

  it('keeps an unfinished one while the list cannot be read', async () => {
    (await opfs.putText(LIST, listOf(ID))).readError = new DOMException('locked', 'NotReadableError');
    await opfs.putText(MAP, '{"version":1}');
    expect(await cleanUpInterruptedOpenings(new OPFSStorage())).toBe(0);
    expect(await opfs.text(MAP)).toBe('{"version":1}');
  });

  // 2026-12-31: it waited 10 s for the list, and nobody could save the competition meanwhile.
  it.each(['before it looks', 'before it removes the entry'])('keeps the competition locked for a moment only, when a tab hangs with the list %s', async (when) => {
    const file = await opfs.putText(LIST, listOf(ID));
    await opfs.putText(MAP, '{"version":1}');
    const hang = () => { void browser.open('hung').locks.request('airq-competitions-index', () => new Promise(() => {})); };
    if (when === 'before it looks') hang();
    else {
      // Asked for while the clean-up reads the list, so the other tab is the next to get it.
      const read = file.getFile.bind(file);
      file.getFile = async () => { file.getFile = read; hang(); return read(); };
    }
    vi.useFakeTimers();
    const ended = vi.fn();
    void cleanUpInterruptedOpenings(new OPFSStorage()).then(ended);
    await vi.advanceTimersByTimeAsync(100);
    const saved = vi.fn();
    void withSessionLock(ID, async () => saved());
    expect(saved).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1500);
    expect(saved).toHaveBeenCalled();
    expect(ended).toHaveBeenCalledWith(0);
    expect(await noted()).toEqual([ID]); // the next start tries again
  });

  it('does not decide by a list that another tab holds', async () => {
    await opfs.putText(LIST, listOf('comp-2-b'));
    await opfs.putText(SESSION, '{"a":1}');
    void browser.open('hung').locks.request('airq-competitions-index', () => new Promise(() => {}));
    vi.useFakeTimers();
    const ended = vi.fn();
    void cleanUpInterruptedOpenings(new OPFSStorage()).then(ended);
    await vi.advanceTimersByTimeAsync(25_000);
    expect(ended).toHaveBeenCalledWith(0);
    expect(await opfs.text(SESSION)).toBe('{"a":1}');
  });
});
