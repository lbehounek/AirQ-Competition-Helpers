/**
 * Version 3 of the format: competitions with variants of the course. An app that knows only
 * version 2 skips a file it does not know without a word, so it must refuse them. Everybody
 * else's files stay as they were, to the last byte.
 *
 * NEVER save `fixtures/format-3.zip` again; the reasons are in format1.test.ts.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FORMAT_VERSION } from '../src/documents';
import { checkProjectFile, openProject, saveProject } from '../src/index';
import { MAX_VARIANTS, MAX_VARIANTS_BYTES, VARIANTS_FILE } from '../src/variants';
import { BACKENDS, competitionFiles, watched, type Backend } from './support/backends';
import { drawn, precision, rally, store, VARIANTS, withVariants, type StoredCompetition } from './support/competitions';
import { documentOf, entriesOf, withDocument, withManifest, withText } from './support/projectFiles';
import { as, check, open, save, SAVED_AT } from './support/results';

const fixture = (name: string) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
const ON_DEVICE = `corridors/${VARIANTS_FILE}`;
/**
 * What 2.31.17 (abdc6d0), the last version without variants, saved from the same competitions.
 * Recorded with its code on 2027-01-01. The two platforms differ in the layout of the sheets:
 * only the browser knows it when the session does not say.
 */
const A_RALLY = 'cb924066371fce98ed64144516ea168b1e41943aea86e74a74e1209015247947';
const A_DRAWN_COURSE = '3c830ad8b357633de99575fbf30736d0e1b55e41ebb94ffa4c950a8f0c92e2b4';
const SAVED_BY_2_31_17: Record<string, Record<string, string>> = {
  browser: { 'a rally': A_RALLY, 'a drawn course': A_DRAWN_COURSE, precision: '4b50c0d064d086d24313f0e1f1d25fb9f1b0bebbcd40a907337633d37578dcf8' },
  Windows: { 'a rally': A_RALLY, 'a drawn course': A_DRAWN_COURSE, precision: 'd5ef437d85ec2f9d09b8fd46f428ee8a09e07865a0d834976d18ca16a47f4c3c' },
};
const stored = () => structuredClone(withVariants().routes![VARIANTS_FILE]) as any;

it('an app of version 3 opens all three versions and no later one', () => {
  expect(FORMAT_VERSION).toBe(3);
});

describe.each(BACKENDS)('variants on $name', ({ name: platform, create }) => {
  let backend: Backend;
  beforeEach(() => { backend = create(); });
  afterEach(() => backend.dispose());

  /** Save a competition whose variants are `content`. */
  async function saveWith(content: unknown, competition: StoredCompetition = withVariants()) {
    await store(backend.storage, { ...competition, routes: { ...competition.routes, [VARIANTS_FILE]: content } });
    return save(backend.storage, competition.entry.id);
  }
  const versionOf = async (file: Blob) => (await documentOf(file, 'manifest.json')).formatVersion;

  it('come back as they were, with the course and the draft', async () => {
    const original = withVariants();
    const saved = await saveWith(stored());
    expect(saved).toMatchObject({ leftBehind: [], valuesLost: [], lostVariants: { all: false, names: [] } });
    expect(await versionOf(saved.file)).toBe(3);
    const { competition } = await open(backend.storage, saved.file);
    const files = await competitionFiles(backend.storage, competition.id);
    expect(files[ON_DEVICE]).toEqual(stored());
    expect(files['corridors/session.json']).toEqual({ ...original.map, id: competition.id, version: 1 });
  });

  it.each([
    ['a rally', rally, undefined],
    ['precision', precision, undefined],
    ['a drawn course', drawn, undefined],
    ['a drawn course whose variants were all deleted', drawn, { version: 1, open: null, variants: [] }],
  ])('without them the file has the same bytes as before: %s', async (what, competition, variants) => {
    const original = competition();
    await store(backend.storage, { ...original, routes: { ...original.routes, ...(variants ? { [VARIANTS_FILE]: variants } : {}) } });
    const { file } = await save(backend.storage, original.entry.id);
    // By entries and not the archive: that has the time of this computer's time zone in it.
    const hash = crypto.createHash('sha256');
    for (const { name, data } of await entriesOf(file)) hash.update(`${name}\n${data.length}\n`).update(data);
    expect(hash.digest('hex')).toBe(SAVED_BY_2_31_17[platform][what.replace(/ whose.*/, '')]);
  });

  it('a competition with nothing but variants is saved and opens', async () => {
    const { editor: _editor, map: _map, mapPicks: _picks, ...rest } = withVariants();
    await store(backend.storage, rest);
    const { root } = await backend.storage.init();
    const dir = await backend.storage.getDirectoryHandle(await backend.storage.getDirectoryHandle(root, 'competitions'), rest.entry.id);
    await backend.storage.writeJSON(await backend.storage.getDirectoryHandle(dir, 'corridors', { create: true }), VARIANTS_FILE, stored());
    const { file } = await save(backend.storage, rest.entry.id);
    const { competition } = await open(backend.storage, file);
    expect((await competitionFiles(backend.storage, competition.id))[ON_DEVICE]).toEqual(stored());
  });

  it('says which damaged variant of the storage is not in the file, and saves the rest', async () => {
    const content = stored();
    content.variants[0].drawing.legs.pop();
    const saved = await saveWith(content);
    expect(saved).toMatchObject({ lostVariants: { all: false, names: [VARIANTS[0].name] }, leftBehind: ['variants.variants[].drawing.legs'], photoCount: 7 });
    expect((await documentOf(saved.file, 'variants.json')).variants).toEqual([stored().variants[1]]);
    expect(await versionOf(saved.file)).toBe(3);
  });

  it.each([
    ['no variants at all', ['x']],
    ['of a later version of the app', { version: 2, variants: [] }],
  ])('a file of the storage that is %s does not stop the backup, and is said', async (_name, content) => {
    const saved = await saveWith(content);
    expect(saved).toMatchObject({ lostVariants: { all: true, names: [] }, leftBehind: [VARIANTS_FILE], photoCount: 7 });
    expect(await versionOf(saved.file)).toBe(2);
  });

  it('a file of version 3 opens with everything in it', async () => {
    const file = new File([fixture('format-3.zip')], 'format-3.zip');
    expect(await check(file)).toMatchObject({
      photoCount: 7, photoProblems: [], leftBehind: [], lostVariants: { all: false, names: [] }, content: { manifest: { formatVersion: 3 } },
    });
    const { competition } = await open(backend.storage, file);
    const files = await competitionFiles(backend.storage, competition.id);
    expect(files[ON_DEVICE]).toEqual(JSON.parse(fixture('format-3.opened.json').toString()));
  });
});

it('variants that cannot be read just now stop the backup, it would not be whole', async () => {
  const backend = BACKENDS[0].create();
  await store(backend.storage, withVariants());
  const failing = new Proxy(backend.storage, {
    get: (target, key) => (key !== 'readJSONResult' ? Reflect.get(target, key, target)?.bind?.(target) ?? Reflect.get(target, key, target)
      : async (dir: never, name: string) => (name === VARIANTS_FILE
        ? { status: 'unreadable', reason: 'io', message: 'busy' } : target.readJSONResult(dir, name))),
  });
  expect(await saveProject(failing, withVariants().entry.id, { savedBy: { platform: 'web' }, now: SAVED_AT }))
    .toMatchObject({ status: 'unreadable', part: 'variants', reason: 'io' });
  backend.dispose();
});

it('a competition whose variants could not be written is not opened, and nothing stays', async () => {
  const backend = BACKENDS[0].create();
  await store(backend.storage, withVariants());
  const { file } = await save(backend.storage, withVariants().entry.id);
  const full = watched(backend.storage, (_step, method, args) => {
    if (method === 'writeJSON' && args[1] === VARIANTS_FILE) throw new DOMException('full', 'QuotaExceededError');
  });
  expect(await openProject(full, await check(file), { fallbackName: 'X' })).toMatchObject({ status: 'not-enough-space', cleanedUp: true });
  backend.dispose();
});

describe('a file from outside', () => {
  let backend: Backend;
  let file: Blob;
  beforeEach(async () => {
    backend = BACKENDS[0].create();
    await store(backend.storage, withVariants());
    ({ file } = await save(backend.storage, withVariants().entry.id));
  });
  afterEach(() => backend.dispose());

  const withVariantsFile = (change: (content: any) => void) => withDocument(file, 'variants.json', change);
  /** Check a file that has to open; the course and the photos have to be there whatever happened. */
  async function checked(changed: Blob) {
    const { project } = as(await checkProjectFile(changed), 'ok');
    expect(project).toMatchObject({ photoCount: 7, photoProblems: [] });
    expect(project.content.map).toMatchObject({ geojson: drawn().map!.geojson, drawing: drawn().map!.drawing });
    return project;
  }

  it.each<[string, (variant: any) => void]>([
    ['a drawing that does not fit together', (v) => { v.drawing.legs.pop(); }],
    ['no drawing', (v) => { delete v.drawing; }],
    ['a place that is none', (v) => { v.drawing.points[0].at = [1e999, 5]; }],
    ['ten thousand points', (v) => { v.drawing.points = Array(10_000).fill(v.drawing.points[0]); }],
  ])('a variant with %s is dropped by its name, the other opens', async (_name, spoil) => {
    const project = await checked(await withVariantsFile((content) => spoil(content.variants[0])));
    expect(project.lostVariants).toEqual({ all: false, names: [VARIANTS[0].name] });
    expect(project.content.variants).toEqual({ open: VARIANTS[1].id, variants: [stored().variants[1]] });
  });

  it.each<[string, (file: Blob) => Promise<Blob>]>([
    ['is not JSON', (f) => withText(f, 'variants.json', '{"version":1,')],
    ['has a wrong form', (f) => withText(f, 'variants.json', '[]')],
    ['has no list', (f) => withText(f, 'variants.json', '{"version":1,"variants":{}}')],
    ['has no version', (f) => withText(f, 'variants.json', '{"variants":[]}')],
    ['was changed since', async (f) => withManifest(
      await withText(f, 'variants.json', '{"version":1,"open":null,"variants":[]}'),
      await documentOf(f, 'manifest.json'),
    )],
  ])('variants whose file %s are gone as a whole, and it is said', async (_name, spoil) => {
    const project = await checked(await spoil(file));
    expect(project).toMatchObject({ lostVariants: { all: true, names: [] }, content: { variants: { open: null, variants: [] } } });
  });

  it.each<[string, (content: any) => void]>([
    ['a later version of the list', (content) => { content.version = 2; }],
    ['a later version of a drawing', (content) => { content.variants[1].drawing.version = 2; }],
    ['something to follow', (content) => { content.variants[0].drawing.legs[0].along = 'cable'; }],
  ])('%s this app does not know asks for an update instead of losing it', async (_name, change) => {
    expect(await checkProjectFile(await withVariantsFile(change))).toMatchObject({ status: 'newer-format', formatVersion: 3 });
  });

  it('a file of an even later version is refused, as 2.31.17 refuses this one', async () => {
    expect(await checkProjectFile(await withManifest(file, { formatVersion: 4 })))
      .toMatchObject({ status: 'newer-format', formatVersion: 4 });
  });

  it('nonsense beside the drawing does not cost the variant', async () => {
    const { content, lostVariants, leftBehind } = await checked(await withVariantsFile((c) => {
      c.open = { a: 1 };
      c.variants = [
        { ...c.variants[0], id: '../../evil', name: 5, savedAt: 'yesterday', colour: 'red' },
        { ...c.variants[0], id: 'v-1', name: '  A\u0000\u202e  B\n', drawing: { ...c.variants[0].drawing, course: 'f'.repeat(64) } },
        { ...c.variants[0], id: 'v-1', name: 'x'.repeat(5000) },
        { ...c.variants[0], name: 'a b' },
      ];
    }));
    expect(lostVariants).toEqual({ all: false, names: [] });
    expect(leftBehind).toEqual(['variants.variants[].colour']);
    expect(content.variants.open).toBeNull();
    expect(content.variants.variants.map(({ id, name, savedAt }) => [id, name, savedAt === null])).toEqual([
      ['v-2', 'A', true], ['v-1', 'A B', false], ['v-3', 'x'.repeat(40), false], [VARIANTS[0].id, 'a b (2)', false],
    ]);
    // A variant belongs to no course, or the map would take it for the drawing of one.
    expect(content.variants.variants.map(({ drawing }) => drawing.course)).toEqual([null, null, null, null]);
  });

  it('no more variants than the app allows, and the message about the others stays short', async () => {
    const project = await checked(await withVariantsFile((c) => {
      c.variants = Array.from({ length: 5000 }, (_, i) => ({ ...c.variants[0], id: `v-${i}`, name: `N${i}` }));
    }));
    expect(project.content.variants.variants.map(({ name }) => name)).toEqual(Array.from({ length: MAX_VARIANTS }, (_, i) => `N${i}`));
    expect(project.lostVariants.names).toHaveLength(MAX_VARIANTS);
  });

  it('what does not fit into the size is left out, and a smaller one behind it is not', async () => {
    const places = Array.from({ length: 300_000 }, (_, i) => [14 + i / 1e6, 50.123456]);
    const big = (v: any) => ({ ...v.drawing.legs[2], line: [v.drawing.points[2].at, ...places, v.drawing.points[3].at] });
    const project = await checked(await withVariantsFile((c) => {
      const [small, other] = c.variants;
      const large = { ...small, drawing: { ...small.drawing, legs: [...small.drawing.legs.slice(0, 2), big(small)] } };
      expect(JSON.stringify(large).length).toBeGreaterThan(MAX_VARIANTS_BYTES / 2);
      c.variants = [{ ...large, name: 'L1' }, { ...large, id: 'v-l2', name: 'L2' }, other];
    }));
    expect(project.content.variants.variants.map(({ name }) => name)).toEqual(['L1', VARIANTS[1].name]);
    expect(project.lostVariants.names).toEqual(['L2']);
  });
});
