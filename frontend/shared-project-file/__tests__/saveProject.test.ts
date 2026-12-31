import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { SafeReadStorage } from '@airq/shared-storage';
import { MAX_PHOTO_BYTES } from '../src/limits';
import { saveProject, type ProjectLocks } from '../src/index';
import { allFiles, BACKENDS, type Backend } from './support/backends';
import { picture, rally, store, type StoredCompetition } from './support/competitions';
import { as, check, noLocks, save, SAVED_AT } from './support/results';

const ID = rally().entry.id;
const options = { savedBy: { platform: 'web' }, now: SAVED_AT };

/** The storage with one method replaced for some arguments. */
function replacing(storage: SafeReadStorage, method: keyof SafeReadStorage, replacement: (name: string) => unknown): SafeReadStorage {
  return new Proxy(storage, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target);
      if (typeof value !== 'function') return value;
      return async (...args: unknown[]) => {
        const replaced = key === method ? await replacement(String(args[1])) : undefined;
        return replaced === undefined ? value.apply(target, args) : replaced;
      };
    },
  });
}

describe.each(BACKENDS)('saving on $name', ({ create }) => {
  let backend: Backend;
  beforeEach(() => { backend = create(); });
  afterEach(() => backend.dispose());

  it('never changes the storage', async () => {
    await store(backend.storage, rally());
    const before = await allFiles(backend.storage);
    await save(backend.storage, ID);
    expect(await allFiles(backend.storage)).toEqual(before);
  });

  // 2026-12-31: "missing" was said of a photo that is there and only changed while being read.
  it('does not call a photo missing whose content cannot be read', async () => {
    await store(backend.storage, rally());
    const changed = async () => { throw new DOMException('changed', 'NotFoundError'); };
    const source = { size: 10, slice: () => source, arrayBuffer: changed };
    const saved = await save(replacing(backend.storage, 'getPhotoBlob', (id) => (id.startsWith('pm-2222') ? source : undefined)), ID);
    expect(saved.photoProblems.map((p) => p.reason)).toEqual(['unreadable']);
  });

  it('reports every photo that is not in the file', async () => {
    const original = rally();
    const { 'photo-1767000000003-rejected': _gone, ...photos } = original.photos;
    await store(backend.storage, { ...original, photos: { ...photos, 'photo-1767000000004-png': new TextEncoder().encode('GIF89a') } });
    const storage = replacing(backend.storage, 'getPhotoBlob', (id) => {
      if (id.startsWith('pm-2222')) throw new Error('EIO');
      return id.startsWith('pm-3333') ? { size: MAX_PHOTO_BYTES + 1 } : undefined;
    });
    const saved = await save(storage, ID);
    const expected = [
      { photoId: 'pm-22222222-2222-3333-4444-555555555555', filename: 'pm-22222222-2222-3333-4444-555555555555.JPG', reason: 'unreadable' },
      { photoId: 'photo-1767000000003-rejected', filename: 'photo-1767000000003-rejected.JPG', reason: 'missing' },
      { photoId: 'photo-1767000000004-png', filename: 'Snímek č. 4.png', reason: 'not-a-photo' },
      { photoId: 'pm-33333333-2222-3333-4444-555555555555', filename: 'IMG_9.JPG', reason: 'too-large' },
    ];
    expect(saved.photoProblems).toEqual(expected);
    expect(saved.photoCount).toBe(3);
    // Whoever opens the file is told as well.
    const project = await check(saved.file);
    expect(project.photoProblems).toEqual(expected.map((problem) => ({ ...problem, reason: 'missing' })));
    expect(project.content.manifest.missingPhotos).toHaveLength(4);
  });

  it.each<[string, Partial<StoredCompetition>, string]>([
    ['editor', { editor: { mode: 'track' } }, 'editor'],
    ['editor', { editor: { ...rally().editor, sets: { set1: { photos: 'none' }, set2: {} } } }, 'editor'],
    ['map', { map: { ...rally().map, markers: 'none' } }, 'map'],
    ['map', { map: { ...rally().map, geojson: { type: 'FeatureCollection' } } }, 'map'],
  ])('refuses a damaged session of the %s', async (_name, change, part) => {
    await store(backend.storage, { ...rally(), ...change });
    expect(as(await saveProject(backend.storage, ID, options), 'unreadable')).toMatchObject({ part, reason: 'damaged' });
  });

  it.each([['session.json', 'editor'], ['map-picks.json', 'map-picks'], ['original-kml-2.json', 'route']])(
    'refuses when %s cannot be read right now', async (name, part) => {
      await store(backend.storage, rally());
      const storage = replacing(backend.storage, 'readJSONResult', (file) =>
        (file === name ? { status: 'unreadable', reason: 'io', message: 'locked' } : undefined));
      expect(as(await saveProject(storage, ID, options), 'unreadable')).toEqual({ status: 'unreadable', part, reason: 'io', message: 'locked' });
    });

  it('refuses a session that is not JSON, and goes on without a damaged derived file', async () => {
    await store(backend.storage, rally());
    const broken = (name: string) => replacing(backend.storage, 'readJSONResult', (file) =>
      (file === name ? { status: 'unreadable', reason: 'parse', message: 'Unexpected end', text: '{' } : undefined));
    expect(as(await saveProject(broken('session.json'), ID, options), 'unreadable').reason).toBe('damaged');
    expect((await save(broken('map-picks.json'), ID)).leftBehind).toEqual(['map-picks.json']);
    expect((await save(broken('original-kml-2.json'), ID)).originalRouteLost).toBe(true);
  });

  // 2026-12-30: only a file that is no JSON was passed over; one of a wrong shape blocked
  // every backup, although the map writes it again by itself.
  it.each<[string, unknown]>([
    ['no object', 'nonsense'], ['nothing', null], ['no list of picks', { version: 1 }], ['picks that are no list', { version: 1, picks: 'none' }],
  ])('goes on without a map-picks.json that holds %s', async (_name, content) => {
    await store(backend.storage, rally());
    const storage = replacing(backend.storage, 'readJSONResult', (file) => (file === 'map-picks.json' ? { status: 'ok', data: content } : undefined));
    const saved = await save(storage, ID);
    expect(saved).toMatchObject({ photoCount: 7, photoProblems: [], leftBehind: ['map-picks.json'] });
    // Handed over all the same, so the editor gets the list when the file is opened.
    expect((await check(saved.file)).content.map!.handedOver).toBe(true);
  });

  it('reports fields it does not know, and nonsense in optional ones, but saves', async () => {
    const { editor, map, ...rest } = rally();
    await store(backend.storage, {
      ...rest,
      editor: { ...editor, brandNew: 1, layoutMode: 'diagonal' },
      map: { ...map, noGpsTrayOpen: 'yes', groundMarkers: [{ id: 'g', lng: null, lat: 1, type: 'X' }, { id: 'h', lng: 2, lat: 1, type: 'X' }] },
    });
    const saved = await save(backend.storage, ID);
    expect(saved.leftBehind).toEqual(['brandNew', 'groundMarkers[].lng', 'layoutMode', 'noGpsTrayOpen']);
    expect((await check(saved.file)).content.map!.groundMarkers).toEqual([{ id: 'h', lng: 2, lat: 1, type: 'X' }]);
  });

  it('takes the name from the session when the list is lost', async () => {
    await store(backend.storage, rally());
    const { root } = await backend.storage.init();
    await backend.storage.writeJSON(root, 'competitions-index.json', 'nonsense');
    expect((await check((await save(backend.storage, ID)).file)).name).toBe(rally().entry.name);
  });

  it('has nothing to save for an unknown, deleted or empty competition', async () => {
    expect(await saveProject(backend.storage, ID, options)).toEqual({ status: 'nothing-to-save' });
    await store(backend.storage, { entry: rally().entry, photos: {} });
    expect(await saveProject(backend.storage, ID, options)).toEqual({ status: 'nothing-to-save' });
    expect(await saveProject(backend.storage, 'comp-other', options)).toEqual({ status: 'nothing-to-save' });
  });

  it('says when it would not fit into 4 GB', async () => {
    const ids = Array.from({ length: 30 }, (_, i) => `p${i}`);
    await store(backend.storage, {
      ...rally(),
      map: { ...rally().map, noGpsPhotos: ids.map((photoId) => ({ photoId, filename: photoId })) },
    });
    // 190 MB each, but only on paper: every slice is the same few bytes.
    const content = new Blob([picture('jpg', 1)]);
    const storage = replacing(backend.storage, 'getPhotoBlob', () => ({ size: 190 * 1024 * 1024, slice: () => content }));
    expect(await saveProject(storage, ID, options)).toEqual({ status: 'too-large' });
  });

  it('can be cancelled at every photo, and reports progress', async () => {
    await store(backend.storage, rally());
    const seen: string[] = [];
    as(await saveProject(backend.storage, ID, { ...options, onProgress: ({ phase, done, total }) => seen.push(`${phase} ${done}/${total}`) }), 'saved');
    expect(seen).toEqual(Array.from({ length: 8 }, (_, done) => `reading ${done}/7`));
    for (let stopAt = 0; stopAt <= 7; stopAt++) {
      const controller = new AbortController();
      const onProgress = ({ done }: { done: number }) => { if (done === stopAt) controller.abort(); };
      expect(await saveProject(backend.storage, ID, { ...options, signal: controller.signal, onProgress })).toEqual({ status: 'cancelled' });
    }
    expect(await saveProject(backend.storage, ID, { ...options, signal: AbortSignal.abort() })).toEqual({ status: 'cancelled' });
  });

  it('holds the lock of the competition for the sessions only', async () => {
    await store(backend.storage, rally());
    let held = false;
    const locks: ProjectLocks = {
      ...noLocks,
      withCompetition: async (id, run) => {
        expect(id).toBe(ID);
        held = true;
        try { return await run(); } finally { held = false; }
      },
    };
    const storage = replacing(backend.storage, 'getPhotoBlob', () => { expect(held).toBe(false); return undefined; });
    const sessions = replacing(storage, 'readJSONResult', (name) => {
      if (name === 'session.json') expect(held).toBe(true);
      return undefined;
    });
    as(await saveProject(sessions, ID, { ...options, locks }), 'saved');
  });
});
