/**
 * Variants of a course: named copies of a drawing, kept beside the one being worked on.
 * The same content is in `corridors/variants.json` on the device and in `variants.json` of
 * a project file, so both are read here, see `drawing.ts` for why. The map gets it through
 * `@airq/shared-project-file/variants`.
 *
 * Every variant is read by itself. One that cannot be used is dropped and named in `lost`;
 * the others, the course and the photos do not depend on it. Whoever shows or stores the
 * result has to say so: a variant that is gone without a word is lost work.
 */
import type { CourseDrawing } from '../../shared-route-network/src/index.ts';
import { courseDrawing, VARIANT_ID } from './drawing';
import { cut, uniqueName } from './names';
import {
  ShapeError, UnknownValueError, isObject, leaf, newNotes, textMatching, type ReadNotes, type Shape,
} from './shapes';

/** One saved copy of a drawing. */
export interface CourseVariant {
  readonly id: string;
  /** Not empty, at most `MAX_VARIANT_NAME` long, and no other variant has it. */
  readonly name: string;
  /** When the content was last saved, as ISO; null when the file does not say. */
  readonly savedAt: string | null;
  /** `course` is always null: a variant belongs to no course until it is opened beside one. `variant` is missing. */
  readonly drawing: CourseDrawing;
}

/** All variants of one competition. Never changed in place. */
export interface CourseVariants {
  /** In the order the list shows them. */
  readonly variants: readonly CourseVariant[];
  /**
   * The variant that was last saved or opened; null for none. It does not say what the drawing on
   * screen is, that is in the drawing itself (`variant`). Only of two equal ones it is the one meant.
   */
  readonly open: string | null;
}

export const NO_VARIANTS: CourseVariants = { variants: [], open: null };

/** Name of the file, next to the session of the map. */
export { VARIANTS_FILE } from '@airq/competitions';
/** Version of the content, apart from the version of the project file. */
const VARIANTS_VERSION = 1;

/**
 * Limits for storing and for reading alike. RAISING ONE needs a new `FORMAT_VERSION`: an app
 * with the lower limit would drop the variants above it.
 *
 * Measured on 2027-01-01 with the released map data: a course of 5 to 12 legs along roads,
 * railways and rivers has 15 to 80 kB, the recorded track of a five-hour flight 0.8 MB. So
 * twelve real variants take about 1 MB, and the limit stops only what is not a course.
 */
export const MAX_VARIANTS = 12;
export const MAX_VARIANTS_BYTES = 8 * 1024 * 1024;
export const MAX_VARIANT_NAME = 40;

/** What was lost while reading. */
export interface LostVariants {
  /** True when there was something and nothing of it could be read. */
  all: boolean;
  /** Names of the single ones that were dropped; an empty text for one without a name. */
  names: string[];
}
export const NOTHING_LOST: LostVariants = { all: false, names: [] };

/** A name as it may be stored: one line without invisible characters. May be empty. */
export const cleanVariantName = (name: string): string =>
  name.normalize('NFC').replace(/[\p{Cf}\p{Cs}]/gu, '').replace(/[\p{Cc}\s]+/gu, ' ').trim();

/** `name` cleaned, shortened and with "(2)", "(3)"… when it is taken; `fallback` for an empty one. */
export const freeVariantName = (name: string, taken: readonly string[], fallback: string): string =>
  uniqueName(cleanVariantName(name), taken, fallback, MAX_VARIANT_NAME);

/**
 * Name for a copy of the variant `name`: "A (kopie)", with `word` in the language of the user.
 * The addition always fits. A copy of a copy does not get a second one, it gets a number.
 */
export function copiedVariantName(name: string, taken: readonly string[], word: string): string {
  const suffix = ` (${word})`;
  const plain = name.replace(/ \(\d{1,4}\)$/, '');
  const base = plain.endsWith(suffix) ? plain.slice(0, -suffix.length) : name;
  return freeVariantName(cut(base, MAX_VARIANT_NAME - suffix.length) + suffix, taken, word);
}

/** The content of the file. */
export const storedVariants = ({ open, variants }: CourseVariants) => ({ version: VARIANTS_VERSION, open, variants });

const bytesOf = (variant: CourseVariant): number => new TextEncoder().encode(JSON.stringify(variant)).length;

/**
 * Size of all variants in bytes, as `MAX_VARIANTS_BYTES` counts them: without the few around
 * them, and without the indentation that makes the file on Windows about three times larger.
 */
export const variantsBytes = ({ variants }: CourseVariants): number => variants.reduce((sum, variant) => sum + bytesOf(variant), 0);

const idShape = textMatching(VARIANT_ID, 'an id');
const timeShape = leaf('a time', (value): value is string =>
  typeof value === 'string' && value.length <= 40 && !Number.isNaN(Date.parse(value)));

/** `read`, or `fallback` for nonsense in a field the drawing does not depend on. */
function readOr<T>(shape: Shape<T>, value: unknown, fallback: T): T {
  try {
    return shape.read(value, '', newNotes(true));
  } catch (error) {
    if (error instanceof ShapeError) return fallback;
    throw error;
  }
}

const KNOWN_FIELDS: ReadonlySet<string> = new Set(['id', 'name', 'savedAt', 'drawing'] satisfies Array<keyof CourseVariant>);

/** The name of a stored record, as far as it has one. */
const nameOf = (raw: unknown): string =>
  (isObject(raw) && typeof raw.name === 'string' ? cleanVariantName(raw.name.slice(0, 1000)) : '');

/**
 * Read the content of the file. Throws `ShapeError` when it is none at all, and
 * `UnknownValueError` for one of a later version; with `notes.tolerant` off also for a single
 * variant with a value this app does not know.
 */
export function readVariants(value: unknown, path: string, notes: ReadNotes): { content: CourseVariants; lost: LostVariants } {
  if (!isObject(value)) throw new ShapeError(path, 'an object');
  if (typeof value.version === 'number' && value.version > VARIANTS_VERSION) throw new UnknownValueError(`${path}.version`, String(VARIANTS_VERSION));
  if (value.version !== VARIANTS_VERSION) throw new ShapeError(`${path}.version`, String(VARIANTS_VERSION));
  if (!Array.isArray(value.variants)) throw new ShapeError(`${path}.variants`, 'a list');
  const at = `${path}.variants[]`;
  const raws: unknown[] = value.variants;
  const variants: CourseVariant[] = [];
  const names: string[] = [];
  const ids = new Set(raws.flatMap((raw) => (isObject(raw) ? [readOr(idShape, raw.id, '')] : [])));
  const used = new Set<string>();
  let bytes = 0;

  /** Leave one out and remember its name. A hostile file must not fill the screen with them. */
  const drop = (raw: unknown, where: string) => {
    notes.leftBehind.add(where);
    if (names.length < MAX_VARIANTS) names.push(shortName(nameOf(raw)));
  };
  for (const raw of raws) {
    // Counted before anything in it is looked at.
    if (variants.length >= MAX_VARIANTS) {
      drop(raw, at);
      if (names.length >= MAX_VARIANTS) break;
      continue;
    }
    let drawing: CourseDrawing;
    try {
      // Both are only what a variant always has there: it belongs to no course and is itself no copy of one.
      const { variant: _of, ...read } = courseDrawing.read(isObject(raw) ? raw.drawing : undefined, `${at}.drawing`, notes);
      drawing = { ...read, course: null };
    } catch (error) {
      if (!(error instanceof ShapeError) || (error instanceof UnknownValueError && !notes.tolerant)) throw error;
      drop(raw, error.path);
      continue;
    }
    // Everything else only describes the drawing, so nonsense there does not cost the work.
    const fields = raw as Record<string, unknown>;
    for (const key of Object.keys(fields)) if (!KNOWN_FIELDS.has(key)) notes.leftBehind.add(`${at}.${key}`);
    const id = freeId(readOr(idShape, fields.id, ''), used, ids);
    const variant: CourseVariant = {
      id,
      name: freeVariantName(nameOf(raw), variants.map(({ name }) => name), String.fromCharCode(65 + variants.length)),
      savedAt: readOr<string | null>(timeShape, fields.savedAt, null),
      drawing,
    };
    const size = bytesOf(variant);
    if (bytes + size > MAX_VARIANTS_BYTES) {
      drop(raw, at);
      continue;
    }
    bytes += size;
    used.add(id);
    variants.push(variant);
  }
  const open = typeof value.open === 'string' && used.has(value.open) ? value.open : null;
  return { content: { variants, open }, lost: { all: false, names } };
}

/** A name for a message, as short as a stored one. Empty stays empty. */
const shortName = (name: string): string => (name ? freeVariantName(name, [], '') : '');

/** `id`, or another one when it is taken or is none. Never one a later variant has. */
function freeId(id: string, used: ReadonlySet<string>, all: ReadonlySet<string>): string {
  if (id && !used.has(id)) return id;
  for (let n = 1; ; n++) {
    const candidate = `v-${n}`;
    if (!used.has(candidate) && !all.has(candidate)) return candidate;
  }
}

/** What is in the file of the device. */
export type StoredVariants =
  | { status: 'ok'; content: CourseVariants; lost: LostVariants; /** For the log, without the content. */ problems: string[] }
  /** Written by a later version of the app: nothing may be written over it. */
  | { status: 'newer'; problem: string }
  /** Not variants at all. */
  | { status: 'damaged'; problem: string };

/**
 * The content of `corridors/variants.json`. The reason is for the log: it says where the
 * problem is, never what is there, because a course is secret until the competition.
 */
export function readStoredVariants(value: unknown): StoredVariants {
  const notes = newNotes(true);
  try {
    return { status: 'ok', ...readVariants(value, 'variants', notes), problems: [...notes.leftBehind].sort() };
  } catch (error) {
    if (!(error instanceof ShapeError)) throw error;
    return { status: error instanceof UnknownValueError ? 'newer' : 'damaged', problem: error.message };
  }
}
