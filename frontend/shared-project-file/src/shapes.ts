/**
 * A small description language for JSON: one description reads a value (checking it
 * and copying only what is known) and can also list the fields it knows.
 *
 * WHY both from one place: `__tests__/sessionFields.test.ts` compares that list with
 * the session types of the apps. A field added to an app and unknown here fails the
 * test, instead of silently missing in every file users save.
 */

/** What happened while reading. */
export interface ReadNotes {
  /**
   * True for data of our own storage: a value of a wrong type in an optional field is
   * left behind and noted, because one odd value must not stop a backup. False for a
   * file from outside, where it means the file is not what it claims to be.
   */
  tolerant: boolean;
  /** Paths of the fields that were left behind although nobody decided so. */
  leftBehind: Set<string>;
}

/** The value does not have the described form. `path` says where, without the value. */
export class ShapeError extends Error {
  override name = 'ShapeError';
  readonly path: string;
  constructor(path: string, expected: string) {
    super(`${path || 'content'}: expected ${expected}`);
    this.path = path;
  }
}

/** One known field, for the comparison with the types of the apps. */
export interface KnownField {
  path: string;
  /** Set when the field, with everything below it, is not carried over on purpose. */
  leftOut?: string;
  /** The allowed values of a closed list. */
  values?: readonly string[];
}

export interface Shape<T> {
  read(value: unknown, path: string, notes: ReadNotes): T;
  fields(path: string): KnownField[];
}

interface OptionalField<T> {
  optional: Shape<T>;
}
interface LeftOutField {
  leftOut: string;
}
// `any`: a shape of anything, only to look inside it by `infer` below.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type AnyField = Shape<any> | OptionalField<any> | LeftOutField;

/** The TypeScript type a shape reads. */
export type TypeOf<S> = S extends Shape<infer T> ? T : never;

type RecordType<F> = {
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  [K in keyof F as F[K] extends Shape<any> ? K : never]: TypeOf<F[K]>;
} & {
  [K in keyof F as F[K] extends OptionalField<unknown> ? K : never]?: F[K] extends OptionalField<infer T> ? T : never;
};

/** A shape without inner fields. */
const leaf = <T>(expected: string, accept: (value: unknown) => value is T): Shape<T> => ({
  read(value, path) {
    if (!accept(value)) throw new ShapeError(path, expected);
    return value;
  },
  fields: (path) => [{ path }],
});

/** A field that may be missing; `null` counts as missing. */
export const optional = <T>(shape: Shape<T>): OptionalField<T> => ({ optional: shape });

/** A field that is known and deliberately not carried over, with the reason. */
export const leftOut = (reason: string): LeftOutField => ({ leftOut: reason });

/** Longest text of any field; names and labels are far below. */
const MAX_TEXT = 2000;

export const text = leaf('a text', (v): v is string => typeof v === 'string' && v.length <= MAX_TEXT);
export const flag = leaf('true or false', (v): v is boolean => typeof v === 'boolean');
/** Finite: JSON can spell infinity as `1e999`. */
export const number = leaf('a number', (v): v is number => typeof v === 'number' && Number.isFinite(v));
export const textMatching = (pattern: RegExp, expected: string): Shape<string> =>
  leaf(expected, (v): v is string => typeof v === 'string' && pattern.test(v));

/** One of the listed texts. */
export const oneOf = <const V extends readonly string[]>(...values: V): Shape<V[number]> => ({
  ...leaf(values.join(' | '), (v): v is V[number] => typeof v === 'string' && values.includes(v)),
  fields: (path) => [{ path, values }],
});

export const nullable = <T>(shape: Shape<T>): Shape<T | null> => ({
  read: (value, path, notes) => (value === null ? null : shape.read(value, path, notes)),
  fields: shape.fields,
});

/** A required field that older sessions may lack: they get `fallback()`. */
export const orElse = <T>(shape: Shape<T>, fallback: () => T): Shape<T> => ({
  read: (value, path, notes) => (value === undefined || value === null ? fallback() : shape.read(value, path, notes)),
  fields: shape.fields,
});

/**
 * A list. With `dropInvalid`, items of our own storage that make no sense are left
 * behind and noted. Meant for the lists the map itself cleans up when it opens.
 */
export const list = <T>(item: Shape<T>, { dropInvalid = false } = {}): Shape<T[]> => ({
  read(value, path, notes) {
    if (!Array.isArray(value)) throw new ShapeError(path, 'a list');
    return value.flatMap((entry) => {
      try {
        return [item.read(entry, `${path}[]`, notes)];
      } catch (error) {
        if (!dropInvalid || !notes.tolerant || !(error instanceof ShapeError)) throw error;
        notes.leftBehind.add(error.path);
        return [];
      }
    });
  },
  // The list itself as well, so that a list of plain values has a path without `[]`.
  fields: (path) => [{ path }, ...item.fields(`${path}[]`)],
});

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** An object with exactly these fields; any other field is left behind and noted. */
export function record<F extends Record<string, AnyField>>(fields: F): Shape<RecordType<F>> {
  const join = (path: string, key: string) => (path ? `${path}.${key}` : key);
  return {
    read(value, path, notes) {
      if (!isObject(value)) throw new ShapeError(path, 'an object');
      const result: Record<string, unknown> = {};
      for (const [key, field] of Object.entries(fields)) {
        // Own properties only: `constructor` and the like exist on every object.
        const raw = Object.hasOwn(value, key) ? value[key] : undefined;
        if ('leftOut' in field) continue;
        if ('read' in field) {
          result[key] = field.read(raw, join(path, key), notes);
          continue;
        }
        if (raw === undefined) continue;
        try {
          result[key] = field.optional.read(raw, join(path, key), notes);
        } catch (error) {
          if (raw === null) continue;
          if (!notes.tolerant || !(error instanceof ShapeError)) throw error;
          notes.leftBehind.add(error.path);
        }
      }
      for (const key of Object.keys(value)) {
        if (!Object.hasOwn(fields, key)) notes.leftBehind.add(join(path, key));
      }
      return result as RecordType<F>;
    },
    fields: (path) => [
      ...(path ? [{ path }] : []),
      ...Object.entries(fields).flatMap(([key, field]): KnownField[] => {
        const at = join(path, key);
        if ('leftOut' in field) return [{ path: at, leftOut: field.leftOut }];
        return ('read' in field ? field : field.optional).fields(at);
      }),
    ],
  };
}

/** Deepest nesting accepted. GeoJSON needs about ten levels; more would exhaust the stack. */
const MAX_DEPTH = 64;

/** Is every number finite and the nesting reasonable? Without recursion, for the same reason. */
function isPlainJson(root: unknown): boolean {
  const open: Array<{ value: unknown; depth: number }> = [{ value: root, depth: 0 }];
  for (let next = open.pop(); next; next = open.pop()) {
    const { value, depth } = next;
    if (typeof value === 'number' && !Number.isFinite(value)) return false;
    if (typeof value !== 'object' || value === null) continue;
    if (depth >= MAX_DEPTH) return false;
    for (const child of Object.values(value)) open.push({ value: child, depth: depth + 1 });
  }
  return true;
}

export interface GeoJsonObject {
  type: string;
  [key: string]: unknown;
}

/**
 * GeoJSON, kept exactly as it is. Only the frame is checked: real routes contain
 * things a strict check would refuse, for example `null` for an unknown altitude.
 */
export const geoJson: Shape<GeoJsonObject> = leaf('GeoJSON', (value): value is GeoJsonObject => {
  if (!isObject(value) || typeof value.type !== 'string') return false;
  if (value.type === 'FeatureCollection' && !(Array.isArray(value.features) && value.features.every(isObject))) return false;
  return isPlainJson(value);
});
