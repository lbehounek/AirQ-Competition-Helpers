/**
 * A file saved by format version 1 in December 2026. It has to open for ever.
 *
 * NEVER save `fixtures/format-1.zip` again. When this fails, the package has lost the
 * ability to open what users have on their disks; that is what needs repairing. A new
 * version of the format gets a file of its own next to it. `format-1.opened.json` is
 * what has to be stored after opening; it may only grow by fields the apps added.
 */
import fs from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { editorDocument, manifestShape, mapDocument } from '../src/documents';
import { listZip, zipEntryBlob } from '../src/zipReader';
import { BACKENDS, competitionFiles, type Backend } from './support/backends';
import { check, open, save } from './support/results';

const fixture = (name: string) => fs.readFileSync(new URL(`./fixtures/${name}`, import.meta.url));

describe.each(BACKENDS)('a file of version 1 on $name', ({ create }) => {
  let backend: Backend | undefined;
  afterEach(() => backend?.dispose());

  it('opens with everything in it', async () => {
    backend = create();
    const file = new File([fixture('format-1.zip')], 'format-1.zip');
    expect(await check(file)).toMatchObject({ name: 'Rallye „Žďár“ 1/2 "finále"', photoCount: 7, photoProblems: [], leftBehind: [] });
    const { competition } = await open(backend.storage, file);
    const files = await competitionFiles(backend.storage, competition.id);
    const opened = JSON.stringify({ competition, files })
      .replaceAll(competition.id, 'COMPETITION')
      .replaceAll((files['session.json'] as { id: string }).id, 'SESSION');
    expect(JSON.parse(opened)).toEqual(JSON.parse(fixture('format-1.opened.json').toString()));
  });

  // Whoever does not draw must not get files that an older app refuses to open.
  it('is saved again as version 1, with the same map to the byte', async () => {
    backend = create();
    const file = new File([fixture('format-1.zip')], 'format-1.zip');
    const { competition } = await open(backend.storage, file);
    const saved = await save(backend.storage, competition.id);
    expect((await check(saved.file)).content.manifest.formatVersion).toBe(1);
    const map = async (zip: Blob) => {
      const entry = (await listZip(zip)).find(({ name }) => name === 'map.json')!;
      return (await zipEntryBlob(zip, entry)).text();
    };
    expect(await map(saved.file)).toBe(await map(file));
  });

  it('opens the same when the Windows app has saved it', async () => {
    backend = create();
    const file = (name: string) => new File([fixture(name)], name);
    const [web, windows] = [await check(file('format-1.zip')), await check(file('format-1.windows.zip'))];
    expect(windows.savedBy.platform).toBe('windows');
    expect(windows.photoProblems).toEqual([]);
    expect(windows.content.editor).toEqual(web.content.editor);
    expect(windows.content.map).toEqual(web.content.map);
  });
});

/**
 * Closed lists as they were in version 1. A value may be added in `src/documents.ts`
 * without changing this. One listed here may never disappear from there: files that
 * contain it exist, and they would stop opening.
 */
const FLAGS = ['pick', 'pick-track', 'pick-turning', 'neutral', 'reject'];
const SHEETS = ['set1', 'set2'];
const VALUES = {
  editor: {
    mode: ['track', 'turningpoint'],
    layoutMode: ['landscape', 'portrait'],
    'sets.set1.photos[].flag': FLAGS,
    'candidates.photos[].flag': FLAGS,
    'removedMapPhotos[].flag': FLAGS,
    'sets.set1.photos[].keptOff': ['track', 'turningpoint'],
    'candidates.photos[].keptOff': ['track', 'turningpoint'],
    'removedMapPhotos[].keptOff': ['track', 'turningpoint'],
    'mapPicks[].wanted': SHEETS,
    'mapPicks[].applied': SHEETS,
    'sets.set1.photos[].canvasState.labelPosition': ['top-left', 'top-right', 'bottom-left', 'bottom-right'],
    'sets.set1.photos[].canvasState.circle.color': ['white', 'red', 'yellow'],
  },
  map: {
    discipline: ['precision', 'rally'],
    'markers[].flag': ['pick', 'pick-track', 'pick-turning', 'reject'],
    'markers[].sheet': SHEETS,
    originalRoute: ['kept', 'none', 'lost'],
  },
  manifest: { discipline: ['precision', 'rally'], format: ['airq-project'] },
};

describe('closed lists', () => {
  it.each([
    ['editor', editorDocument, VALUES.editor],
    ['map', mapDocument, VALUES.map],
    ['manifest', manifestShape, VALUES.manifest],
  ] as const)('every value of version 1 is still known: %s', (_name, shape, values) => {
    const known = new Map(shape.fields('').map((field) => [field.path, field.values ?? []]));
    for (const [path, expected] of Object.entries(values)) expect(known.get(path), path).toEqual(expect.arrayContaining(expected));
    // Nothing forgotten above: the same fields as in the sheets on screen repeat in the others.
    // The drawings came with version 2 and have their list in format2.test.ts, the class of ultralights with
    // version 4; the map sheet came after version 1 without a version of its own and has its lists in mapSheet.test.ts.
    const lists = [...known].filter(([path, list]) => list.length > 0 && !/^(?:drawing|mapSheet)|^ulClass$/.test(path) && !/^(?:sets\.set2|setsTrack|setsTurning|(?:candidates|removedMapPhotos).*canvasState)/.test(path));
    expect(lists.map(([path]) => path).sort()).toEqual(Object.keys(values).sort());
  });
});
