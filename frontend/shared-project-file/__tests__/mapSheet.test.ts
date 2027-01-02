/**
 * The map sheet in the project file (2027-01-01): it travels with the competition, it never
 * changes the version of the format, and a reader that does not know it loses nothing else.
 */
import zlib from 'node:zlib';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { mapDocument } from '../src/documents';
import { readMapSheet } from '../src/mapSheet';
import { newNotes, number, record, text } from '../src/shapes';
import { listZip, zipEntryBlob } from '../src/zipReader';
import { archive } from './support/archives';
import { BACKENDS, competitionFiles, type Backend } from './support/backends';
import { drawn, rally, store, type StoredCompetition } from './support/competitions';
import { check, open, save } from './support/results';

const SESSION = 'corridors/session.json';
const SHEET = { lng: 14.03, lat: 50.22, paper: 'a4', orientation: 'landscape', scale: 200_000, marginNm: 2 };

/** One document of a saved file. */
async function documentOf(file: Blob, name: string): Promise<any> {
  const entry = (await listZip(file)).find((e) => e.name === name)!;
  return JSON.parse(await (await zipEntryBlob(file, entry)).text());
}

/** `file` with another `map.json`, with a manifest that agrees with it. */
async function withMap(file: Blob, change: (map: any) => void): Promise<Blob> {
  const entries = await Promise.all((await listZip(file)).map(async (entry) => (
    { name: entry.name, data: new Uint8Array(await (await zipEntryBlob(file, entry)).arrayBuffer()) })));
  const map = await documentOf(file, 'map.json');
  change(map);
  const manifest = await documentOf(file, 'manifest.json');
  const data = Buffer.from(JSON.stringify(map));
  Object.assign(manifest.files.find((f: any) => f.path === 'map.json'), { size: data.length, crc32: zlib.crc32(data).toString(16).padStart(8, '0') });
  const replaced: Record<string, Uint8Array> = { 'map.json': data, 'manifest.json': Buffer.from(JSON.stringify(manifest)) };
  return archive(entries.map((entry) => ({ ...entry, data: replaced[entry.name] ?? entry.data })));
}

describe.each(BACKENDS)('a competition with a map sheet on $name', ({ create }) => {
  let backend: Backend;
  beforeEach(() => { backend = create(); });
  afterEach(() => backend.dispose());

  async function saveWith(competition: StoredCompetition, map: object) {
    const changed = { ...competition, map: { ...competition.map!, ...map } };
    await store(backend.storage, changed);
    return save(backend.storage, changed.entry.id);
  }

  it('comes back with its sheet, and nothing is said to be lost', async () => {
    const original = rally();
    const saved = await saveWith(original, { mapSheet: SHEET });
    expect(saved).toMatchObject({ leftBehind: [], valuesLost: [], editsLost: [] });
    expect((await documentOf(saved.file, 'map.json')).mapSheet).toEqual(SHEET);
    const opened = await open(backend.storage, saved.file);
    const session = (await competitionFiles(backend.storage, opened.competition.id))[SESSION] as any;
    expect(session.mapSheet).toEqual(SHEET);
  });

  it('keeps the version of the format it would have without the sheet, so an app from before it opens the file', async () => {
    const version = async (competition: StoredCompetition, map: object) =>
      (await documentOf((await saveWith(competition, map)).file, 'manifest.json')).formatVersion;
    expect(await version(rally('comp-1'), { mapSheet: SHEET })).toBe(1);
    expect(await version(drawn('comp-2'), { mapSheet: SHEET })).toBe(2);
  });

  it('is the same file as without a sheet, but for the sheet', async () => {
    const plain = await documentOf((await saveWith(rally('comp-plain'), {})).file, 'map.json');
    const { mapSheet, ...rest } = await documentOf((await saveWith(rally('comp-sheet'), { mapSheet: SHEET })).file, 'map.json');
    expect(mapSheet).toEqual(SHEET);
    expect(rest).toEqual(plain);
  });

  it.each([
    ['a paper of a later version', { ...SHEET, paper: 'letter' }, 'mapSheet.paper'],
    ['a place that is no number', { ...SHEET, lat: '50' }, 'mapSheet.lat'],
    ['a scale of a globe', { ...SHEET, scale: 50_000_000 }, 'mapSheet.scale'],
    ['something that is no sheet', 'a4', 'mapSheet'],
  ])('a file from outside with %s opens without the sheet and with everything else', async (_, mapSheet, path) => {
    const original = rally();
    const file = await withMap((await saveWith(original, {})).file, (map) => { map.mapSheet = mapSheet; });
    // Not refused, and not "update the app": nothing else depends on the sheet.
    const checked = await check(file);
    expect((checked.content.map as { mapSheet?: unknown }).mapSheet).toBeUndefined();
    expect(checked.leftBehind).toContain(path);
    const opened = await open(backend.storage, file);
    const session = (await competitionFiles(backend.storage, opened.competition.id))[SESSION] as any;
    expect(session.mapSheet).toBeUndefined();
    // The course and the photos are there as they were saved.
    const { geojson, markers } = original.map as { geojson: unknown; markers: unknown[] };
    expect(session.geojson).toEqual(geojson);
    expect(session.markers).toHaveLength(markers.length);
  });
});

describe('a reader from before the sheet', () => {
  // Every version of this package reads a document with `record`: it copies the fields it
  // knows and leaves the others behind. That is what an app from before the sheet does with
  // `mapSheet`, in a file from outside (strict) as in its own storage (tolerant).
  const before = record({ mapStyleId: text, version: number });

  it.each([['strict', false], ['tolerant', true]])('reads a %s document with a sheet exactly as one without it', (_, tolerant) => {
    const notes = newNotes(tolerant), plain = newNotes(tolerant);
    const read = before.read({ mapStyleId: 'esri-topo', version: 3, mapSheet: SHEET }, '', notes);
    expect(read).toEqual(before.read({ mapStyleId: 'esri-topo', version: 3 }, '', plain));
    // Noted for the log, and nothing is reported to the user as lost.
    expect([...notes.leftBehind]).toEqual(['mapSheet']);
    expect(notes.lost).toEqual([]);
    expect(notes.dropped).toEqual([]);
  });

  it('and the reader of today reads everything else the same with a sheet or without', () => {
    const map = { ...rally().map!, originalRoute: 'kept', handedOver: false };
    const { mapSheet, ...withSheet } = mapDocument.read({ ...map, mapSheet: SHEET }, '', newNotes(false));
    expect(mapSheet).toEqual(SHEET);
    expect(withSheet).toEqual(mapDocument.read(map, '', newNotes(false)));
  });
});

describe('the closed lists of a sheet', () => {
  // NEVER take a value away: a competition stored with it would lose its sheet.
  it('still know every paper and orientation a sheet was ever stored with', () => {
    const known = new Map(mapDocument.fields('').map((field) => [field.path, field.values ?? []]));
    expect(known.get('mapSheet.paper')).toEqual(expect.arrayContaining(['a4', 'a3']));
    expect(known.get('mapSheet.orientation')).toEqual(expect.arrayContaining(['landscape', 'portrait']));
  });
});

describe('a stored sheet', () => {
  it('is read as it was stored, and only what is known of it', () => {
    expect(readMapSheet(SHEET)).toEqual(SHEET);
    expect(readMapSheet({ ...SHEET, rotation: 12 })).toEqual(SHEET);
  });

  it('keeps a scale that is not on offer today', () => expect(readMapSheet({ ...SHEET, scale: 500_000 })?.scale).toBe(500_000));

  it.each([[-3, 0], [99, 10], ['wide', 0], [undefined, 0], [2.5, 2.5]])('puts the band %j right as %j and keeps the sheet', (marginNm, expected) => {
    expect(readMapSheet({ ...SHEET, marginNm })?.marginNm).toBe(expected);
  });

  it.each([
    ['nothing', undefined], ['null', null], ['a text', 'a4'], ['a list', [14, 50]], ['no place', { ...SHEET, lng: undefined }],
    ['a place off the Earth', { ...SHEET, lng: 190 }], ['the pole', { ...SHEET, lat: 89 }], ['no number', { ...SHEET, lat: Number.NaN }],
    ['an unknown turn', { ...SHEET, orientation: 'diagonal' }], ['no scale', { ...SHEET, scale: 0 }], ['a broken scale', { ...SHEET, scale: 200000.5 }],
  ])('is none for %s', (_, value) => expect(readMapSheet(value)).toBeNull());
});
