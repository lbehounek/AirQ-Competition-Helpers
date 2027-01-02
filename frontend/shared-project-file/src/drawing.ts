/**
 * The drawing of a course as it is stored: how it is checked, and how to tell whose it is.
 *
 * WHY here and not in the map: the map and the project file have to agree on every detail.
 * A drawing the file carries over and the map then refuses would be lost without a word.
 * So both read it with `courseDrawing`; the map through `@airq/shared-project-file/drawing`,
 * which brings in nothing else of this package.
 *
 * A drawing is an addition to the course. Whatever is wrong with it, the course itself, its
 * corridors and the photos do not depend on it and stay as they are.
 */
import { DISCIPLINES } from '@airq/shared-discipline';
// By its path, as `shared-storage` does it with the rule about an untouched map: the package
// is not among the dependencies of this one.
import {
  courseChecksum,
  LAYERS,
  LEG_PROPERTY,
  type CourseDrawing,
  type Line,
} from '../../shared-route-network/src/index.ts';
import {
  UnknownValueError,
  ShapeError,
  flag,
  isObject,
  leaf,
  list,
  lose,
  newNotes,
  nullable,
  number,
  oneOf,
  optional,
  orElse,
  record,
  repaired,
  text,
  type GeoJsonObject,
  type Shape,
  type TypeOf,
} from './shapes';

/** Points of one course. Real ones have about twenty; each one is drawn as a handle on the map. */
export const MAX_POINTS = 1000;
/** What the id of a saved variant looks like. */
export const VARIANT_ID = /^[\w-]{1,64}$/;
/** Places of all legs together. The track of a whole flight recorded every second has 20,000. */
export const MAX_PLACES = 500_000;

type LngLat = Line[number];

/**
 * A place on the map. The longitude may be past 180 degrees: a map that was turned around the
 * world reports it so, and losing a whole drawing for that would be worse. A latitude past
 * the pole is refused by the map libraries with an exception, so it must not get there.
 */
const isPlace = (value: unknown): value is LngLat =>
  Array.isArray(value) && value.length === 2 && value.every(Number.isFinite) && Math.abs(value[0]) <= 720 && Math.abs(value[1]) <= 90;
const place = leaf('a place', isPlace);
const line = leaf('a line', (value): value is Line => Array.isArray(value) && value.length >= 2 && value.every(isPlace));

/** A list with at most `most` items, counted before any of them is looked at. */
const atMost = <T>(most: number, shape: Shape<T[]>): Shape<T[]> => ({
  read(value, path, notes) {
    if (Array.isArray(value) && value.length > most) throw new ShapeError(path, `at most ${most} items`);
    return shape.read(value, path, notes);
  },
  fields: shape.fields,
});

/** The first version of the model. A later one is a value this app does not know, not damage. */
const version: Shape<1> = {
  read(value, path) {
    if (typeof value === 'number' && value > 1) throw new UnknownValueError(path, '1');
    if (value !== 1) throw new ShapeError(path, '1');
    return value;
  },
  fields: (path) => [{ path }],
};

/** A limit of the rules; null is not checked. */
const limit = orElse(nullable(number), () => null);

const rulesFields = record({
  kind: oneOf('fai', 'own'),
  /** With `fai` only. */
  discipline: optional(oneOf(...DISCIPLINES)),
  /** With `own` only. */
  limits: optional(record({
    legMinNm: limit,
    legMaxNm: limit,
    legsMin: limit,
    legsMax: limit,
    totalMinNm: limit,
    totalMaxNm: limit,
    turnMax: limit,
    straightOnly: orElse(flag, () => false),
  })),
});
/** The rules a drawing is checked against, with what their kind needs. */
const rules: Shape<TypeOf<typeof rulesFields>> = {
  read(value, path, notes) {
    const chosen = rulesFields.read(value, path, notes);
    if (chosen.kind === 'fai' ? !chosen.discipline : !chosen.limits) throw new ShapeError(path, 'complete rules');
    return chosen;
  },
  fields: rulesFields.fields,
};

/**
 * An id as the variants have them (`variants.ts`). Nonsense is none, in a file from outside as
 * well: it is only a label, and without it "Uložit" asks for a name.
 */
const variantId: Shape<string | undefined> = {
  read: (value) => (typeof value === 'string' && VARIANT_ID.test(value) ? value : undefined),
  fields: (path) => [{ path }],
};

/** Every field of a drawing by itself. What has to fit together is in `misfitOf`. */
const drawingFields = record({
  version,
  /** A drawing of a course that was never applied has null. */
  course: orElse(nullable(text), () => null),
  points: atMost(MAX_POINTS, list(record({ id: text, at: place, name: optional(text) }))),
  legs: atMost(MAX_POINTS, list(record({
    along: oneOf('straight', ...LAYERS, 'mix', 'own'),
    state: oneOf('done', 'searching', 'noData', 'lost'),
    scenic: flag,
    line,
    source: optional(text),
    /** The user decided about the leg. Written only when it is so. */
    chosen: optional(leaf('true', (value): value is true => value === true)),
  }))),
  // These two say nothing about the course, so nonsense in our own storage only resets them.
  rules: repaired(orElse(nullable(rules), () => null), () => null),
  dataVersion: repaired(orElse(nullable(text), () => null), () => null),
  /** Which saved variant the drawing belongs to. An app that does not know the field drops it, and with it the claim. */
  variant: optional(variantId),
});
type DrawingFields = TypeOf<typeof drawingFields>;
type LegFields = DrawingFields['legs'][number];

/** The combinations the types `DoneLeg` and `OpenLeg` allow. Any other would break an edit of the course. */
function isPossibleLeg({ along, state, scenic, source }: LegFields): boolean {
  if (source !== undefined && !(along === 'own' && state === 'done')) return false;
  if (state === 'done') return true;
  if (state === 'lost') return along !== 'straight' && !scenic;
  return along !== 'straight' && along !== 'own';
}

const isSamePlace = (a: LngLat, b: LngLat) => a[0] === b[0] && a[1] === b[1];

/** What does not fit together in a drawing whose fields are fine one by one: a path, or null. */
function misfitOf({ points, legs }: DrawingFields): string | null {
  if (legs.length !== Math.max(points.length - 1, 0)) return 'legs';
  if (new Set(points.map(({ id }) => id)).size !== points.length) return 'points[].id';
  // Names of its own on all points or on none: the others would get theirs from the order.
  const named = points.filter(({ name }) => name !== undefined).length;
  if (named !== 0 && named !== points.length) return 'points[].name';
  if (legs.reduce((sum, leg) => sum + leg.line.length, 0) > MAX_PLACES) return 'legs[].line';
  for (const [i, leg] of legs.entries()) {
    if (!isPossibleLeg(leg)) return 'legs[].state';
    // Exactly, not nearly: every edit takes the two for the same place.
    if (!isSamePlace(leg.line[0], points[i].at) || !isSamePlace(leg.line[leg.line.length - 1], points[i + 1].at)) return 'legs[].line';
  }
  return null;
}

/** A drawing that can be opened and edited. Only what is known is copied, like everywhere here. */
export const courseDrawing: Shape<CourseDrawing> = {
  read(value, path, notes) {
    const drawing = drawingFields.read(value, path, notes);
    const misfit = misfitOf(drawing);
    if (misfit !== null) throw new ShapeError(`${path}.${misfit}`, 'a drawing that fits together');
    // `misfitOf` and `rules` have just checked what the types of the model say beyond those of the shape.
    return drawing as CourseDrawing;
  },
  fields: drawingFields.fields,
};

/**
 * A drawing as a field of the map. A damaged one is left behind and noted, in a file from
 * outside as well: the course beside it is whole, and refusing the competition because of
 * an addition to it would cost the user more. A value of a newer version still says so.
 */
export const drawingField = optional<CourseDrawing | undefined>({
  read(value, path, notes) {
    if (value === null) return undefined;
    try {
      return courseDrawing.read(value, path, notes);
    } catch (error) {
      if (!(error instanceof ShapeError) || (error instanceof UnknownValueError && !notes.tolerant)) throw error;
      lose(notes, error.path);
      return undefined;
    }
  },
  fields: courseDrawing.fields,
});

/**
 * The drawing in `value`, for the map that opens its own session. An unusable one is null,
 * with the reason for the log: where the problem is, never what is there. A course must not
 * get into logs, it is secret until the competition.
 */
export function readDrawing(value: unknown, path: string): { drawing: CourseDrawing; problem: null } | { drawing: null; problem: string } {
  try {
    return { drawing: courseDrawing.read(value, path, newNotes(true)), problem: null };
  } catch (error) {
    if (error instanceof ShapeError) return { drawing: null, problem: error.message };
    throw error;
  }
}

/**
 * Whether a drawing was made for this course as it is now. An older version of the app that
 * replaces the course leaves the drawing of the one before beside it.
 */
export const isDrawingOf = (drawing: CourseDrawing, course: unknown): boolean =>
  drawing.course !== null && isObject(course) && drawing.course === courseChecksum(course as never);

/**
 * Whether a course says itself which line is which leg. As `declaredLegs`, but safe for
 * features that were never checked, and without copying every line of the course.
 */
export function declaresLegs(course: GeoJsonObject | null): boolean {
  if (!course) return false;
  const features = course.type === 'FeatureCollection' ? (course.features as unknown[]) : [course];
  return features.some((feature) => isObject(feature) && isObject(feature.properties) && feature.properties[LEG_PROPERTY.order] !== undefined
    && isObject(feature.geometry) && feature.geometry.type === 'LineString');
}
