/**
 * Version 4 of the format: signs that only ultralights have. An app of version 3 drops a sign
 * it does not know from the map and from the answer sheet without a word, measured on
 * d819b2b on 2027-01-02, so it must refuse such a file. Everybody else's files stay as they
 * were; format3.test.ts compares their bytes.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LAA_ONLY } from '../../shared-route-core/src/signs/catalogue';
import { manifestShape, mapDocument } from '../src/documents';
import { SIGNS_OF_VERSION_4 } from '../src/mapDocument';
import { checkProjectFile } from '../src/index';
import { BACKENDS, competitionFiles, type Backend } from './support/backends';
import { rally, store, ultralights, withVariants, type StoredCompetition } from './support/competitions';
import { documentOf, withDocument, withManifest } from './support/projectFiles';
import { check, open, save } from './support/results';

const versionOf = async (file: Blob) => (await documentOf(file, 'manifest.json')).formatVersion;
/** The same competition with this sign as the only one. */
const withSign = (competition: StoredCompetition, type: string): StoredCompetition =>
  ({ ...competition, map: { ...competition.map!, groundMarkers: [{ id: 'g', lng: 14.2, lat: 49.9, type }] } });

it('the signs of version 4 are those older versions do not know', () => {
  expect([...SIGNS_OF_VERSION_4].sort()).toEqual([...LAA_ONLY].sort());
});

// Values are never removed from a list: files with them exist. See format1.test.ts.
it('the values of ultralights stay known', () => {
  const valuesOf = (shape: typeof mapDocument | typeof manifestShape) => new Map(shape.fields('').map(({ path, values }) => [path, values]));
  const map = valuesOf(mapDocument), manifest = valuesOf(manifestShape);
  for (const known of [map, manifest]) {
    expect(known.get('discipline')).toContain('ul');
    expect(known.get('ulClass')).toEqual(['A', 'B']);
  }
  for (const at of ['drawing', 'drawingDraft']) expect(map.get(`${at}.rules.kind`)).toEqual(['fai', 'own', 'laa']);
});

describe.each(BACKENDS)('ultralights on $name', ({ create }) => {
  let backend: Backend;
  beforeEach(() => { backend = create(); });
  afterEach(() => backend.dispose());
  const saved = async (competition: StoredCompetition) => {
    await store(backend.storage, competition);
    return (await save(backend.storage, competition.entry.id)).file;
  };

  it('come back whole: the class in the list and in the map, the sign and the rules', async () => {
    const original = ultralights(), file = await saved(original);
    expect(await versionOf(file)).toBe(4);
    expect(await check(file)).toMatchObject({ discipline: 'ul', ulClass: 'A', leftBehind: [] });
    const { competition } = await open(backend.storage, file);
    expect(competition).toMatchObject({ discipline: 'ul', ulClass: 'A' });
    const files = await competitionFiles(backend.storage, competition.id);
    expect(files['corridors/session.json']).toEqual({ ...original.map, id: competition.id, version: 1 });
  });

  it('a competition without a class stays without one', async () => {
    const { ulClass: _class, ...entry } = ultralights().entry;
    const { competition } = await open(backend.storage, await saved({ ...ultralights(), entry }));
    expect(competition).not.toHaveProperty('ulClass');
  });

  it.each([
    ['a rally with a sign of ultralights', withSign(rally(), 'LETTER_Z'), 4],
    ['ultralights with signs everybody knows', withSign(ultralights(), 'PI'), 2],
    ['variants and a sign of ultralights', withSign(withVariants(), 'HASH'), 4],
    ['variants without one', withVariants(), 3],
  ])('%s: version %#', async (_what, competition, version) => {
    expect(await versionOf(await saved(competition))).toBe(version);
  });

  it.each<[string, (file: Blob) => Promise<Blob>]>([
    ['a class of a later version', (file) => withManifest(file, { ulClass: 'D' })],
    ['a class of a later version in the map', (file) => withDocument(file, 'map.json', (map: any) => { map.ulClass = 'D'; })],
    ['rules of a later version', (file) => withDocument(file, 'map.json', (map: any) => { map.drawingDraft.rules = { kind: 'dsv' }; })],
  ])('%s asks for an update', async (_what, change) => {
    expect(await checkProjectFile(await change(await saved(ultralights())))).toMatchObject({ status: 'newer-format' });
  });
});
