/**
 * One odd value in what an app has stored must neither stop a backup nor take anything
 * else along without a word. Each one used to remove the whole block around it, up to
 * every photo of the tray, and the save was reported as complete (review of 2026-12-29).
 */
import type { SafeReadStorage } from '@airq/shared-storage';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { saveProject } from '../src/index';
import { BACKENDS, competitionFiles, type Backend } from './support/backends';
import { rally, store, type StoredCompetition } from './support/competitions';
import { as, open, save, SAVED_AT } from './support/results';

const SHARED = 'pm-11111111-2222-3333-4444-555555555555';
const TURNING = 'pm-22222222-2222-3333-4444-555555555555';
const NO_GPS = 'pm-44444444-2222-3333-4444-555555555555';
const REJECTED = 'photo-1767000000003-rejected';

/** The rally with something changed in its sessions. */
function changed(change: (editor: any, map: any, whole: StoredCompetition) => void): StoredCompetition {
  const competition = structuredClone(rally());
  change(competition.editor, competition.map, competition);
  // As it is on the disk: JSON turns NaN into null.
  return { ...competition, editor: JSON.parse(JSON.stringify(competition.editor)), map: JSON.parse(JSON.stringify(competition.map)) };
}

describe.each(BACKENDS)('odd values in the storage on $name', ({ create }) => {
  let backend: Backend;
  let storage: SafeReadStorage;
  beforeEach(() => { backend = create(); storage = backend.storage; });
  afterEach(() => backend.dispose());

  /** Save the changed rally and open it again. */
  async function roundTrip(competition: StoredCompetition) {
    await store(storage, competition);
    const saved = await save(storage, competition.entry.id);
    const opened = await open(storage, saved.file, { acceptMissingPhotos: true });
    const files = await competitionFiles(storage, opened.competition.id);
    return { saved, opened, files, editor: files['session.json'] as any, map: files['corridors/session.json'] as any };
  }

  it('nothing is reported for a session without any', async () => {
    const { saved } = await roundTrip(rally());
    expect(saved).toMatchObject({ photoProblems: [], editsLost: [], valuesLost: [], leftBehind: [], layoutUnknown: false });
  });

  it.each<[string, (state: any) => void, object]>([
    ['a position', (s) => { s.position.x = NaN; }, { position: { x: 0, y: 0.000123 } }],
    ['the whole position', (s) => { s.position = 'left'; }, { position: { x: 0, y: 0 } }],
    ['the zoom', (s) => { s.scale = NaN; }, { scale: 1 }],
    // Without a number the editor drew the photo black (2026-12-30). NaN is stored as null.
    ['the brightness', (s) => { s.brightness = '5'; }, { brightness: 0 }],
    ['the brightness, no number', (s) => { s.brightness = NaN; }, { brightness: 0 }],
    ['the contrast, no number', (s) => { s.contrast = NaN; }, { contrast: 1 }],
    ['the white balance', (s) => { s.whiteBalance.tint = null; }, { whiteBalance: { temperature: 12, tint: 0, auto: false } }],
    ['the circle', (s) => { s.circle.radius = NaN; }, { circle: undefined }],
    ['the colour of the circle', (s) => { s.circle.color = 'pink'; }, { circle: undefined }],
    ['the place of the letter', (s) => { s.labelPosition = 'middle'; }, { labelPosition: undefined }],
  ])('%s: the rest of the edits stays, and the photo is named', async (_name, spoil, repaired) => {
    const competition = changed((editor) => {
      for (const sets of [editor.sets, editor.setsTrack]) spoil(sets.set1.photos[0].canvasState);
    });
    const { saved, editor } = await roundTrip(competition);
    expect(saved).toMatchObject({ photoCount: 7, photoProblems: [], valuesLost: [], editsLost: [{ photoId: SHARED, filename: `${SHARED}.JPG` }] });
    expect(saved.leftBehind.length).toBeGreaterThan(0);
    const original = (rally().editor as any).sets.set1.photos[0].canvasState;
    const expected = JSON.parse(JSON.stringify({ ...original, ...repaired }));
    expect(editor.sets.set1.photos[0].canvasState).toEqual(expected);
    expect(editor.setsTrack.set1.photos[0].canvasState).toEqual(expected);
  });

  it('a name or a letter that is no text, in every block that holds photos', async () => {
    const { saved, editor } = await roundTrip(changed((e) => {
      e.setsTurning.set1.photos[1].filename = 5;
      e.setsTurning.set1.title = 7;
      e.candidates.photos[0].label = ['A'];
      e.sets.set1.photos[1].flag = 'maybe';
    }));
    expect(saved).toMatchObject({ photoCount: 7, photoProblems: [], valuesLost: ['editor'] });
    expect(saved.editsLost.map((photo) => photo.photoId).sort()).toEqual([
      'photo-1767000000001-x1y2z3', REJECTED, 'placeholder-1767000000002-q',
    ]);
    const expected = rally().editor as any;
    expect(editor.setsTurning.set1.photos).toMatchObject([{ id: TURNING, label: 'TP1' }, { filename: '', isPlaceholder: true }]);
    expect(editor.candidates.photos).toHaveLength(expected.candidates.photos.length);
    expect(editor.sets.set1.photos[1]).toMatchObject({ label: 'B' });
    expect(editor.sets.set1.photos[1]).not.toHaveProperty('flag');
  });

  it('a photo with an unusual id gets another one, the same everywhere, and nothing is lost', async () => {
    const odd = 'old.photo.1';
    const { saved, opened, files, editor, map } = await roundTrip(changed((e, m, whole) => {
      const rename = (value: object) => JSON.parse(JSON.stringify(value).replaceAll(`"${SHARED}"`, `"${odd}"`));
      Object.assign(e, rename(e));
      Object.assign(m, rename(m));
      whole.mapPicks = rename(whole.mapPicks!);
      whole.photos[odd] = whole.photos[SHARED];
      delete whole.photos[SHARED];
    }));
    expect(saved).toMatchObject({ photoCount: 7, photoProblems: [], editsLost: [], valuesLost: [], leftBehind: [] });
    expect(opened.photoProblems).toEqual([]);
    const id: string = editor.sets.set1.photos[0].id;
    expect(id).toMatch(/^old-photo-1-[0-9a-f]{8}$/);
    expect(editor.setsTrack.set1.photos[0].id).toBe(id);
    expect(editor.mapNotMeasured).toEqual([id]);
    expect(map.markers[0]).toMatchObject({ photoId: id, label: 'A' });
    expect((files['map-picks.json'] as any).picks.find((pick: any) => pick.photoId === id)).toMatchObject({ set: 'set1', label: 'A' });
    expect(files[`photos/${id}`]).toBe(Buffer.from(rally().photos[SHARED]).toString('hex'));
  });

  it('two unusual ids that look alike stay two photos', async () => {
    const { saved, files } = await roundTrip(changed((e, _m, whole) => {
      e.candidates.photos[0].id = 'a.b';
      e.candidates.photos[1].id = 'a:b';
      // Windows does not take a colon; what matters is that the two are not mixed up.
      whole.photos['a.b'] = whole.photos[REJECTED];
    }));
    expect(saved.photoCount + saved.photoProblems.length).toBe(7);
    expect(Object.keys(files).filter((name) => name.startsWith('photos/a-b-'))).toHaveLength(saved.photoCount - 5);
  });

  it('a photo without an id, or a record that is none, keeps its place and is reported as missing', async () => {
    const { saved, opened, editor } = await roundTrip(changed((e) => {
      delete e.setsTurning.set1.photos[0].id;
      e.candidates.photos[1] = null;
    }));
    // The turning point is on the map too, so its picture is in the file all the same.
    expect(saved).toMatchObject({ photoCount: 6, editsLost: [], valuesLost: [], leftBehind: ['candidates.photos[]'] });
    expect(saved.photoProblems).toEqual([
      { photoId: 'photo-without-id-1', filename: `${TURNING}.JPG`, reason: 'missing' },
      { photoId: 'photo-without-id-2', filename: '', reason: 'missing' },
    ]);
    expect(opened.photoProblems).toEqual(saved.photoProblems);
    expect(editor.setsTurning.set1.photos).toMatchObject([{ id: 'photo-without-id-1', label: 'TP1' }, { isPlaceholder: true }]);
    expect(editor.candidates.photos).toHaveLength(2);
  });

  it.each<[string, (editor: any) => void]>([
    ['the tray', (e) => { e.candidates.photos = 'none'; }],
    ['the tray as a whole', (e) => { e.candidates = [1]; }],
    ['the sheets of the track', (e) => { e.setsTrack = 'none'; }],
    ['a sheet of the turning points', (e) => { e.setsTurning.set2 = null; }],
    ['the photos of a sheet', (e) => { e.setsTurning.set1.photos = { 0: {} }; }],
  ])('refuses to save when the photos of %s cannot be read at all', async (_name, spoil) => {
    await store(storage, changed(spoil));
    const result = await saveProject(storage, rally().entry.id, { savedBy: { platform: 'web' }, now: SAVED_AT });
    expect(as(result, 'unreadable')).toMatchObject({ part: 'editor', reason: 'damaged' });
  });

  it('letters of the map: one that makes no sense does not take the others along', async () => {
    const { saved, editor } = await roundTrip(changed((e) => { e.mapLabels = ['C', 5, 'D']; e.mapNotMeasured = [SHARED, {}]; }));
    expect(editor.mapLabels).toEqual(['C', 'D']);
    expect(editor.mapNotMeasured[0]).toBe(SHARED);
    expect(saved.valuesLost).toEqual(['editor']);
  });

  it('a marker keeps its photo when a detail of it is nonsense', async () => {
    const { saved, map } = await roundTrip(changed((_e, m) => {
      m.markers[0].label = 5;
      m.markers[1].capturedAt.lat = NaN;
      m.markers[3].label = 5;
      m.noGpsPhotos[0].timestamp = 7;
    }));
    expect(saved).toMatchObject({ photoCount: 7, photoProblems: [], valuesLost: ['map'] });
    expect(saved.editsLost).toEqual([
      { photoId: SHARED, filename: 'Kostel svatého Jiří' },
      { photoId: TURNING, filename: 'IMG_10.JPG' },
      { photoId: NO_GPS, filename: 'Rybník' },
    ]);
    expect(map.markers).toHaveLength(4);
  });

  it('a photo the map cannot place is reported, unless the editor has it', async () => {
    const { saved, map } = await roundTrip(changed((_e, m) => {
      m.markers[0].lat = NaN; // on a sheet of the editor as well
      m.markers[2].lng = NaN;
      m.noGpsPhotos[0].filename = null;
    }));
    expect(saved.photoCount).toBe(5);
    expect(saved.photoProblems).toEqual([
      { photoId: 'pm-33333333-2222-3333-4444-555555555555', filename: 'IMG_9.JPG', reason: 'unusable' },
      { photoId: NO_GPS, filename: 'Rybník', reason: 'unusable' },
    ]);
    expect(map.markers.map((marker: any) => marker.id)).toEqual(['m2', 'm4']);
  });
});
