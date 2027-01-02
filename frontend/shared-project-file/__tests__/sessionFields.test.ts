/**
 * Every field an app stores has to be decided about in `src/documents.ts`: carried
 * over, or left out with a reason. This compares the types of the apps with that list.
 *
 * IF THIS TEST FAILS after you added a field: a saved competition would silently lose
 * it. Add it to the matching shape in `src/documents.ts` (an optional field needs no
 * new version of the format), and to `support/competitions.ts`, so that the round trip
 * covers it. Only if it means nothing on another computer, add it there as `leftOut`.
 *
 * IF IT FAILS after you added a VALUE to a closed list (a flag, a colour, a discipline):
 * add it to the same `oneOf` there. The version of the format stays. An app without the
 * value says about a file that uses it "saved by a newer version", not "damaged"
 * (`UnknownValueError`), and still opens all the others. Raise `FORMAT_VERSION` only when
 * an existing field or value starts to mean something else, or disappears.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { describe, expect, it } from 'vitest';
import { storedEditorSession, storedListEntry, storedMapPicks, storedMapSession } from '../src/documents';
import type { KnownField, Shape } from '../src/shapes';
import { drawn, precision, rally, ultralights } from './support/competitions';

/** `frontend/` with the apps. Another checkout can be compared through the variable. */
const FRONTEND = process.env.AIRQ_COMPARE_WITH ?? fileURLToPath(new URL('../../', import.meta.url));

interface Compared {
  what: string;
  file: string;
  type: string;
  shape: Shape<unknown>;
  sample: unknown[];
  /** Known fields the type does not have, each with the reason. */
  notInType: Record<string, string>;
}

const COMPARED: Compared[] = [
  {
    what: 'session of the editor',
    file: 'photo-helper/src/types/api.ts',
    type: 'ApiPhotoSession',
    shape: storedEditorSession,
    sample: [rally().editor, precision().editor],
    notInType: {
      ...Object.fromEntries(
        ['sets.set1', 'sets.set2', 'setsTrack.set1', 'setsTrack.set2', 'setsTurning.set1', 'setsTurning.set2', 'candidates']
          .map((at) => `${at}.photos`)
          .concat('removedMapPhotos')
          .map((at) => [`${at}[].labelUpdatedAt`, 'only in sessions saved before 2026-12-29']),
      ),
    },
  },
  {
    what: 'session of the map',
    file: 'map-corridors/src/hooks/useCorridorSessionOPFS.ts',
    type: 'CorridorsSession',
    shape: storedMapSession,
    // The map sheet is in none of the stored competitions of the tests: the files saved from them must stay as they are.
    sample: [rally().map, precision().map, drawn().map, ultralights().map, { mapSheet: { lng: 14.03, lat: 50.22, paper: 'a4', orientation: 'landscape', scale: 200_000, marginNm: 2 } }],
    notInType: { baseStyle: 'only in sessions of older versions' },
  },
  {
    what: 'entry in the list',
    file: 'competitions/src/types.ts',
    type: 'CompetitionMetadata',
    shape: storedListEntry,
    sample: [rally().entry, ultralights().entry],
    notInType: {},
  },
  {
    what: 'list of photos handed over by the map',
    file: 'shared-handoff/src/types.ts',
    type: 'MapPicksFile',
    shape: storedMapPicks,
    sample: [rally().mapPicks],
    notInType: {},
  },
];

/** One field of a type: its path and, for a closed list of texts, the texts. */
type TypeField = Pick<KnownField, 'path' | 'values'>;

const program = ts.createProgram(
  COMPARED.map(({ file }) => path.join(FRONTEND, file)),
  {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    allowImportingTsExtensions: true,
    jsx: ts.JsxEmit.ReactJSX,
    noEmit: true,
    strict: true,
    skipLibCheck: true,
    types: [],
  },
);
const checker = program.getTypeChecker();

/**
 * Fields of a type, as deep as the shape goes: what the shape treats as one value
 * (GeoJSON, anything left out) is not looked into.
 */
function fieldsOf(type: ts.Type, at: string, known: ReadonlyMap<string, KnownField>, all: readonly string[]): TypeField[] {
  const parts = type.isUnion() ? type.types : [type];
  const values = parts.flatMap((part) => (part.isStringLiteral() ? [part.value] : []));
  const own: TypeField[] = at ? [{ path: at, ...(values.length > 0 ? { values } : {}) }] : [];
  const isOpen = !at || (known.has(at) && !known.get(at)!.leftOut && all.some((p) => p.startsWith(`${at}.`) || p.startsWith(`${at}[]`)));
  if (!isOpen) return own;
  return [
    ...own,
    ...parts.flatMap((part): TypeField[] => {
      if (checker.isArrayType(part)) {
        return fieldsOf(checker.getTypeArguments(part as ts.TypeReference)[0], `${at}[]`, known, all);
      }
      if (!(part.flags & ts.TypeFlags.Object)) return [];
      return checker.getPropertiesOfType(part).flatMap((property) =>
        fieldsOf(checker.getTypeOfSymbol(property), at ? `${at}.${property.name}` : property.name, known, all));
    }),
  ];
}

/** The exported type `name` of a file. */
function typeOf(file: string, name: string): ts.Type {
  const source = program.getSourceFile(path.join(FRONTEND, file));
  const symbol = source && checker.getSymbolAtLocation(source);
  const found = symbol && checker.getExportsOfModule(symbol).find((s) => s.name === name);
  if (!found) throw new Error(`${name} is not exported from ${file} any more; point this test to its new place`);
  return checker.getDeclaredTypeOfSymbol(found);
}

/** Every path that has a value in a stored object. */
function pathsIn(value: unknown, at = ''): string[] {
  if (Array.isArray(value)) return [at, ...value.flatMap((item) => pathsIn(item, `${at}[]`))];
  if (typeof value !== 'object' || value === null) return [at];
  return [at, ...Object.entries(value).flatMap(([key, child]) => pathsIn(child, at ? `${at}.${key}` : key))];
}

describe.each(COMPARED)('$what', ({ file, type, shape, sample, notInType }) => {
  const known = new Map(shape.fields('').map((field) => [field.path, field]));
  const inType = fieldsOf(typeOf(file, type), '', known, [...known.keys()]);
  const pathsInType = new Set(inType.map((field) => field.path));

  it('has no field nobody decided about', () => {
    expect(inType.length).toBeGreaterThan(4); // a type that was not found has none
    expect([...pathsInType].filter((at) => !known.has(at)), 'a new field; see the top of this file').toEqual([]);
  });

  it('has no value the format refuses', () => {
    const refused = inType.flatMap(({ path: at, values = [] }) => {
      const allowed = known.get(at)?.values;
      return allowed ? values.filter((value) => !allowed.includes(value)).map((value) => `${at}: ${value}`) : [];
    });
    expect(refused, 'a new value of a closed list; see the top of this file').toEqual([]);
  });

  it('is not listed with fields that do not exist', () => {
    const extra = [...known.keys()].filter((at) => !pathsInType.has(at) && !(at in notInType));
    expect(extra).toEqual([]);
  });

  it('is fully covered by the competitions of the tests', () => {
    const covered = new Set(sample.flatMap((value) => pathsIn(value)));
    // The photos have one shape everywhere, and so have the two drawings, so a field is
    // enough in any of the places.
    const general = (at: string) => at
      .replace(/^(?:sets|setsTrack|setsTurning)\.set[12]\.photos|^candidates\.photos|^removedMapPhotos/, 'PHOTOS')
      .replace(/^drawing(?:Draft)?(?=\.)/, 'DRAWING');
    const generalCovered = new Set([...covered].map(general));
    const missing = [...known.values()].filter((field) => !field.leftOut && !generalCovered.has(general(field.path)));
    expect(missing.map((field) => field.path)).toEqual([]);
  });
});
