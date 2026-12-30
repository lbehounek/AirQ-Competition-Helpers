/** Save, open on either platform, and compare everything that was stored. */
import { loadCompetitionsIndex, type CompetitionsIndex } from '@airq/competitions';
import { ElectronStorage, type SafeReadStorage } from '@airq/shared-storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { checkProjectFile } from '../src/index';
import { listZip } from '../src/zipReader';
import { allFiles, BACKENDS, competitionFiles, type Backend } from './support/backends';
import { picture, precision, rally, store, type StoredCompetition } from './support/competitions';
import { as, open, OPENED_AT, save } from './support/results';

/** The list as the start page would load it. */
async function list(storage: SafeReadStorage): Promise<CompetitionsIndex> {
  const { root } = await storage.init();
  const competitionsDir = await storage.getDirectoryHandle(root, 'competitions', { create: true });
  const { index, recovery } = await loadCompetitionsIndex(storage, { root, competitionsDir });
  expect(recovery).toBeNull();
  return index;
}

/** The stored editor session as it has to come out: only ids and the counter differ. */
function expectedEditor(session: Record<string, unknown>, sessionId: unknown): unknown {
  const text = JSON.stringify({ ...session, id: sessionId, version: 1 });
  return JSON.parse(text.replaceAll(String(session.id), String(sessionId)));
}

/** The stored map session as it has to come out. */
function expectedMap({ map, routes }: StoredCompetition, id: string): unknown {
  const { baseStyle, ...session } = map!;
  return {
    ...session,
    id,
    version: 1,
    originalKmlFile: routes ? 'original-kml.json' : null,
    ...(baseStyle ? { mapStyleId: 'mapbox-satellite' } : {}),
  };
}

const hex = (photos: StoredCompetition['photos'], ids: string[]) =>
  Object.fromEntries(ids.map((id) => [`photos/${id}`, Buffer.from(photos[id]).toString('hex')]));

describe.each(BACKENDS)('$name', ({ create }) => {
  let backend: Backend;
  beforeEach(() => { backend = create(); });
  afterEach(() => { backend.dispose(); vi.restoreAllMocks(); });

  it('a rally comes back whole, next to the original', async () => {
    const { storage } = backend;
    const original = rally();
    await store(storage, original);
    const before = await competitionFiles(storage, original.entry.id);

    const saved = await save(storage, original.entry.id);
    expect(saved).toMatchObject({ photoCount: 7, photoProblems: [], originalRouteLost: false, leftBehind: [] });
    expect(saved.fileName).toBe('Rallye „Žďár“ 1-2 -finále 2026-12-29.zip');

    const { competition } = await open(storage, saved.file);
    const { id } = competition;
    expect(id).not.toBe(original.entry.id);
    const files = await competitionFiles(storage, id);
    const sessionId = (files['session.json'] as { id: string }).id;
    expect(sessionId).not.toBe(original.editor!.id);

    const name = 'Rallye „Žďár“ 1/2 "finále" (2)';
    expect(files).toEqual({
      ...hex(original.photos, Object.keys(original.photos).filter((photo) => !photo.includes('orphan'))),
      'session.json': { ...(expectedEditor(original.editor!, sessionId) as object), competition_name: name },
      'corridors/session.json': expectedMap(original, id),
      'corridors/original-kml.json': original.routes!['original-kml-2.json'],
      'map-picks.json': expect.objectContaining({ version: 1, updatedAt: OPENED_AT.toISOString(), markerLabels: ['E'] }),
    });

    // The original is as it was, and the new one is listed and open.
    expect(await competitionFiles(storage, original.entry.id)).toEqual(before);
    const index = await list(storage);
    expect(index.activeCompetitionId).toBe(id);
    expect(index.competitions).toEqual([
      { ...original.entry, isActive: false },
      {
        id,
        name,
        discipline: 'rally',
        createdAt: original.entry.createdAt,
        lastModified: OPENED_AT.toISOString(),
        photoCount: 2,
        isActive: true,
      },
    ]);
  });

  it('a precision competition from an older version', async () => {
    const { storage } = backend;
    const original = precision();
    await store(storage, original);
    const { competition } = await open(storage, (await save(storage, original.entry.id)).file, { replaces: original.entry.id });
    expect(competition).toMatchObject({ name: 'Přesné létání', discipline: 'precision', photoCount: 1 });
    const files = await competitionFiles(storage, competition.id);
    // Its session does not say how the sheets are printed; the file does (`layout.ts`).
    expect(files['session.json']).toEqual({
      ...(expectedEditor(original.editor!, (files['session.json'] as { id: string }).id) as object),
      ...(storage instanceof ElectronStorage ? {} : { layoutMode: 'landscape' }),
    });
    expect(files['corridors/session.json']).toEqual(expectedMap(original, competition.id));
    expect(Object.keys(files).sort()).toEqual([
      // No `map-picks.json`: the map had not handed anything over.
      'corridors/session.json', 'photos/photo-1768000000001-a', 'photos/pm-old', 'session.json',
    ]);
  });

  // 2026-12-30: the format did not know the photos removed in the editor, nor what the map
  // had asked for. After opening they were gone with their pictures and edits, the next
  // look at the map put them back on the sheet, and it undid the moves made by hand.
  it('a photo of the map that was removed in the editor stays removed and can be returned', async () => {
    const { storage } = backend;
    const original = rally();
    // Only the editor has this one: the map has deleted it, so nothing else brings its picture.
    const removed = 'pm-55555555-2222-3333-4444-555555555555';
    const [edited] = (original.editor!.sets as { set1: { photos: Array<Record<string, unknown>> } }).set1.photos;
    const removedMapPhotos = [{ ...edited, id: removed, filename: 'IMG_11.JPG', keptOff: 'track' }];
    const mapPicks = [{ photoId: removed, sent: true, wanted: 'set2', applied: 'set1' }];
    Object.assign(original.editor!, { removedMapPhotos, mapPicks });
    original.photos[removed] = picture('jpg', 55);
    await store(storage, original);

    const saved = await save(storage, original.entry.id);
    expect(saved).toMatchObject({ photoCount: 8, photoProblems: [], leftBehind: [] });
    const { competition } = await open(storage, saved.file, { replaces: original.entry.id });
    const files = await competitionFiles(storage, competition.id);
    const session = files['session.json'] as { id: string };
    expect(session).toMatchObject({ mapPicks, removedMapPhotos: [{ ...removedMapPhotos[0], sessionId: session.id, url: '' }] });
    expect(files).toMatchObject(hex(original.photos, [removed]));
  });

  it('saved a second time, the content is the same', async () => {
    const { storage } = backend;
    await store(storage, rally());
    const first = await save(storage, rally().entry.id);
    const opened = await open(storage, first.file, { replaces: rally().entry.id });
    const second = await save(storage, opened.competition.id);
    const contents = async (file: Blob) =>
      (await listZip(file)).filter((entry) => entry.name !== 'manifest.json').map(({ name, crc32, size }) => ({ name, crc32, size }));
    expect(await contents(second.file)).toEqual(await contents(first.file));
  });

  it('into an empty storage, without calling it a recovered list', async () => {
    const { storage } = backend;
    await store(storage, rally());
    const { file } = await save(storage, rally().entry.id);
    backend.dispose();
    backend = create();
    const warn = vi.spyOn(console, 'warn');
    const { competition } = await open(backend.storage, file);
    expect((await list(backend.storage)).competitions).toEqual([{ ...competition, isActive: true }]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('stores one picture for the map and the editor, and nothing of this computer', async () => {
    const { storage } = backend;
    const original = rally();
    await store(storage, original);
    const { root } = await storage.init();
    const dir = await storage.getDirectoryHandle(await storage.getDirectoryHandle(root, 'competitions'), original.entry.id);
    await storage.writeJSON(dir, 'photo-helper-picks.json', { version: 1, updatedAt: '', picks: [] });
    await storage.savePhotoThumb(await storage.getDirectoryHandle(dir, 'photos'), 'pm-11111111-2222-3333-4444-555555555555', new Blob(['thumb']));

    const { file } = await save(storage, original.entry.id);
    const names = (await listZip(file)).map((entry) => entry.name);
    expect(names.slice(0, 4)).toEqual(['manifest.json', 'editor.json', 'map.json', 'route/original.kml']);
    expect(names.slice(4).sort()).toEqual([
      'photos/photo-1767000000001-x1y2z3.jpg',
      'photos/photo-1767000000003-rejected.jpg',
      'photos/photo-1767000000004-png.png',
      'photos/pm-11111111-2222-3333-4444-555555555555.jpg',
      'photos/pm-22222222-2222-3333-4444-555555555555.jpg',
      'photos/pm-33333333-2222-3333-4444-555555555555.jpg',
      'photos/pm-44444444-2222-3333-4444-555555555555.png',
    ]);
    // Stored entries, so the bytes of the archive are the texts themselves.
    const everything = Buffer.from(await file.arrayBuffer()).toString('utf8');
    for (const secret of ['workingDir', 'C:\\\\Users', original.entry.id, String(original.editor!.id), 'sessionId']) {
      expect(everything).not.toContain(secret);
    }
  });

  it('a competition with only a map, or only the editor', async () => {
    const { storage } = backend;
    const { editor: _editor, ...onlyMap } = rally('comp-1-map');
    const { map: _map, mapPicks: _picks, routes: _routes, ...onlyEditor } = precision('comp-2-editor');
    await store(storage, onlyMap, onlyEditor);

    const map = await open(storage, (await save(storage, 'comp-1-map')).file);
    expect(map.competition.photoCount).toBe(0);
    // The editor needs a session to open the competition at all.
    expect((await competitionFiles(storage, map.competition.id))['session.json']).toMatchObject({
      competition_name: map.competition.name, mode: 'track', sets: { set1: { title: 'SP - TPX', photos: [] } },
    });

    const editor = await open(storage, (await save(storage, 'comp-2-editor')).file);
    expect(Object.keys(await competitionFiles(storage, editor.competition.id)).some((name) => name.startsWith('corridors'))).toBe(false);
  });

  it('checking alone changes nothing', async () => {
    const { storage } = backend;
    await store(storage, rally());
    const { file } = await save(storage, rally().entry.id);
    const before = await allFiles(storage);
    const { project } = as(await checkProjectFile(file), 'ok');
    expect(project).toMatchObject({
      name: rally().entry.name,
      discipline: 'rally',
      savedAt: '2026-12-29T12:00:00.000Z',
      savedBy: { platform: 'web', appVersion: '1.2.3' },
      photoCount: 7,
      photoProblems: [],
      leftBehind: [],
    });
    expect(await allFiles(storage)).toEqual(before);
  });

  it('a route whose original text was lost stays marked as such', async () => {
    const { storage } = backend;
    await store(storage, { ...rally(), routes: {} });
    const saved = await save(storage, rally().entry.id);
    expect(saved.originalRouteLost).toBe(true);
    const files = await competitionFiles(storage, (await open(storage, saved.file)).competition.id);
    expect(files['corridors/session.json']).toMatchObject({ originalKmlFile: 'original-kml.json' });
    expect(files).not.toHaveProperty('corridors/original-kml.json');
  });

  it('a GPX from an older version stays a route without a KML', async () => {
    // Those versions stored an empty text for it. The opened competition then claimed to
    // have a KML, and the map warned on every export that it is lost (2026-12-29).
    const { storage } = backend;
    const { originalKmlFile: _file, ...map } = rally().map!;
    await store(storage, { ...rally(), map, routes: { 'original-kml.json': { text: '' } } });
    const saved = await save(storage, rally().entry.id);
    expect(saved.originalRouteLost).toBe(false);
    expect((await listZip(saved.file)).map((entry) => entry.name)).not.toContain('route/original.kml');
    const files = await competitionFiles(storage, (await open(storage, saved.file)).competition.id);
    expect(files['corridors/session.json']).toMatchObject({ originalKmlFile: null, geojson: map.geojson });
    expect(files).not.toHaveProperty('corridors/original-kml.json');
  });

  it('an empty text in a named file is a lost KML', async () => {
    const { storage } = backend;
    await store(storage, { ...rally(), routes: { 'original-kml-2.json': { text: '' } } });
    const saved = await save(storage, rally().entry.id);
    expect(saved.originalRouteLost).toBe(true);
    const files = await competitionFiles(storage, (await open(storage, saved.file)).competition.id);
    expect(files['corridors/session.json']).toMatchObject({ originalKmlFile: 'original-kml.json' });
    expect(files).not.toHaveProperty('corridors/original-kml.json');
  });

  it('an unknown discipline stays unknown', async () => {
    const { storage } = backend;
    const { discipline: _discipline, ...entry } = precision().entry;
    await store(storage, { ...precision(), entry });
    const { competition } = await open(storage, (await save(storage, entry.id)).file);
    expect(competition).not.toHaveProperty('discipline');
  });
});
