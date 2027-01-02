/**
 * Version 2 of the format: competitions with a drawn course or an unfinished drawing. An
 * app that knows only version 1 would print other corridors and lose the draft, so it must
 * refuse them. Everybody else's files stay version 1 (format1.test.ts).
 *
 * NEVER save `fixtures/format-2.zip` again; the reasons are in format1.test.ts.
 */
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mapDocument } from '../src/documents';
import { checkProjectFile, saveProject } from '../src/index';
import { BACKENDS, competitionFiles, type Backend } from './support/backends';
import { drawn, precision, rally, store, type StoredCompetition } from './support/competitions';
import { documentOf, withDocument } from './support/projectFiles';
import { as, check, open, save, SAVED_AT } from './support/results';

const fixture = (name: string) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const SESSION = 'corridors/session.json';

/** `file` with another `map.json`. */
const withMap = (file: Blob, change: (map: any) => void) => withDocument(file, 'map.json', change);

describe.each(BACKENDS)('a drawn competition on $name', ({ create }) => {
  let backend: Backend;
  beforeEach(() => { backend = create(); });
  afterEach(() => backend.dispose());

  /** Save a competition with another session of the map. */
  async function saveWith(competition: StoredCompetition, map: object) {
    const changed = { ...competition, map: { ...competition.map!, ...map } };
    await store(backend.storage, changed);
    return save(backend.storage, changed.entry.id);
  }

  it('comes back with its course, its drawing and its draft', async () => {
    const original = drawn();
    const saved = await saveWith(original, {});
    expect(saved).toMatchObject({ leftBehind: [], valuesLost: [], editsLost: [], photoProblems: [], originalRouteLost: false });
    const opened = await open(backend.storage, saved.file);
    const session = (await competitionFiles(backend.storage, opened.competition.id))[SESSION];
    expect(session).toEqual({ ...original.map, id: opened.competition.id, version: 1 });
  });

  it('is version 2 for a drawn course and for a draft, each by itself', async () => {
    const version = async (competition: StoredCompetition, map: object) =>
      (await documentOf((await saveWith(competition, map)).file, 'manifest.json')).formatVersion;
    expect(await version(drawn('comp-1'), {})).toBe(2);
    expect(await version(drawn('comp-2'), { drawingDraft: undefined })).toBe(2);
    // Declared legs without the drawing: a KML of a drawn course that was imported.
    expect(await version(drawn('comp-3'), { drawingDraft: undefined, drawing: undefined })).toBe(2);
    expect(await version(rally('comp-4'), { drawingDraft: drawn().map!.drawingDraft })).toBe(2);
    expect(await version(precision('comp-5'), { drawingDraft: drawn().map!.drawingDraft })).toBe(2);
    expect(await version(rally('comp-6'), {})).toBe(1);
    expect(await version(precision('comp-7'), {})).toBe(1);
    expect(await version(rally('comp-8'), { drawing: null, drawingDraft: null })).toBe(1);
  });

  it('a competition without a map is version 1', async () => {
    const { map: _map, mapPicks: _picks, routes: _routes, ...onlyEditor } = rally();
    await store(backend.storage, onlyEditor);
    expect((await documentOf((await save(backend.storage, onlyEditor.entry.id)).file, 'manifest.json')).formatVersion).toBe(1);
  });

  it('leaves the drawing of another course behind, and the file is as if there were none', async () => {
    // An older app on the same folder has replaced the course and kept the unknown field.
    const plain = await saveWith(rally('comp-plain'), {});
    const foreign = await saveWith(rally('comp-foreign'), { drawing: drawn().map!.drawing });
    expect(foreign).toMatchObject({ leftBehind: [], valuesLost: [] });
    const text = async (file: Blob) => JSON.stringify(await documentOf(file, 'map.json'));
    expect(await text(foreign.file)).toBe(await text(plain.file));
    expect((await check(foreign.file)).content.manifest.formatVersion).toBe(1);
  });

  it('says when a damaged draft of the storage is not in the file, and saves the rest', async () => {
    const draft = structuredClone(drawn().map!.drawingDraft) as any;
    draft.legs.pop();
    const original = drawn();
    const saved = await saveWith(original, { drawingDraft: draft });
    expect(saved).toMatchObject({ valuesLost: ['map'], leftBehind: ['drawingDraft.legs'], editsLost: [], photoCount: 7 });
    const opened = await open(backend.storage, saved.file);
    const { drawingDraft: _draft, ...rest } = original.map!;
    expect((await competitionFiles(backend.storage, opened.competition.id))[SESSION]).toEqual({ ...rest, id: opened.competition.id, version: 1 });
  });

  it('a file of version 2 opens with everything in it', async () => {
    const file = new File([fixture('format-2.zip')], 'format-2.zip');
    expect(await check(file)).toMatchObject({ photoCount: 7, photoProblems: [], leftBehind: [], content: { manifest: { formatVersion: 2 } } });
    const { competition } = await open(backend.storage, file);
    const files = await competitionFiles(backend.storage, competition.id);
    expect(JSON.parse(JSON.stringify(files[SESSION]).replaceAll(competition.id, 'COMPETITION')))
      .toEqual(JSON.parse(fixture('format-2.opened.json').toString()));
  });
});

describe('a file from outside', () => {
  let backend: Backend;
  let file: Blob;
  beforeEach(async () => {
    backend = BACKENDS[0].create();
    await store(backend.storage, drawn());
    ({ file } = await save(backend.storage, drawn().entry.id));
  });
  afterEach(() => backend.dispose());

  it.each<[string, string, (map: any) => void]>([
    ['a drawing that does not fit together', 'drawing.legs', (map) => { map.drawing.legs.pop(); }],
    ['a draft of the wrong kind', 'drawingDraft', (map) => { map.drawingDraft = 'x'; }],
    ['a draft with a place that is none', 'drawingDraft.points[].at', (map) => { map.drawingDraft.points[0].at = [1e999, 5]; }],
    ['a draft with ten thousand points', 'drawingDraft.points', (map) => { map.drawingDraft.points = Array(10_000).fill(map.drawingDraft.points[0]); }],
  ])('%s is left out, and the course and the photos open', async (_name, path, spoil) => {
    const { project } = as(await checkProjectFile(await withMap(file, spoil)), 'ok');
    expect(project).toMatchObject({ photoCount: 7, photoProblems: [], leftBehind: [path] });
    const damaged = path.split('.')[0] as 'drawing' | 'drawingDraft';
    const other = damaged === 'drawing' ? 'drawingDraft' : 'drawing';
    expect(project.content.map).toMatchObject({ geojson: drawn().map!.geojson, [other]: drawn().map![other] });
    expect(project.content.map![damaged]).toBeUndefined();
  });

  it.each<[string, (map: any) => void]>([
    ['something to follow', (map) => { map.drawingDraft.legs[0].along = 'cable'; }],
    ['a later version of the drawing', (map) => { map.drawing.version = 2; }],
  ])('with %s this app does not know asks for an update instead of losing it', async (_name, change) => {
    expect(await checkProjectFile(await withMap(file, change))).toMatchObject({ status: 'newer-format', formatVersion: 2 });
  });

  it('nothing is null where the map expects a drawing or none', async () => {
    const { project } = as(await checkProjectFile(await withMap(file, (map) => { map.drawing = null; })), 'ok');
    expect(project.leftBehind).toEqual([]);
    expect(project.content.map!.drawing).toBeUndefined();
  });
});


/** Closed lists of version 2, see the same in format1.test.ts: a value may be added, never removed. */
const VALUES = {
  'rules.kind': ['fai', 'own'],
  'rules.discipline': ['precision', 'rally'],
  'legs[].along': ['straight', 'road', 'lane', 'rail', 'water', 'power', 'mix', 'own'],
  'legs[].state': ['done', 'searching', 'noData', 'lost'],
};

it('every value of version 2 is still known', () => {
  const lists = mapDocument.fields('').filter(({ path, values }) => values && path.startsWith('drawing'));
  for (const { path, values } of lists) expect(values, path).toEqual(expect.arrayContaining(VALUES[path.replace(/^\w+\./, '') as keyof typeof VALUES]));
  expect(lists).toHaveLength(2 * Object.keys(VALUES).length);
});

it('saving never rejects because of odd features in the course', async () => {
  const backend = BACKENDS[0].create();
  const course = { type: 'FeatureCollection', features: [{ type: 'Feature', properties: { airqLeg: 0 }, geometry: { type: 'LineString' } }, {}] };
  await store(backend.storage, { ...rally(), map: { ...rally().map!, geojson: course } });
  as(await saveProject(backend.storage, rally().entry.id, { savedBy: { platform: 'web' }, now: SAVED_AT }), 'saved');
  backend.dispose();
});
