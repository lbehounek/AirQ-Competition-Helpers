// What the files of the map say about the user's work. On its own, without imports,
// because `shared-storage` uses it as well (`wasCompetitionDeleted`).

/** The lists Map Corridors keeps the user's work in; the rest are settings. */
const CORRIDORS_CONTENT_LISTS = ['markers', 'groundMarkers', 'noGpsPhotos'];

/**
 * Is this the session Map Corridors creates by merely being opened: no route, no
 * unfinished drawing of one and nothing placed? A missing field counts as empty,
 * but a value of any unexpected type counts as content, because it may be damaged
 * work of the user.
 */
export const isUntouchedCorridorsSession = (raw: unknown): boolean => {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return false;
  const session = raw as Record<string, unknown>;
  const isMissing = (value: unknown) => value === undefined || value === null;
  const isEmptyList = (value: unknown) =>
    isMissing(value) || (Array.isArray(value) && value.length === 0);
  return (
    isMissing(session.geojson) &&
    isMissing(session.drawingDraft) &&
    CORRIDORS_CONTENT_LISTS.every((key) => isEmptyList(session[key]))
  );
};

/** Variants of the course, next to the session of the map. */
export const VARIANTS_FILE = 'variants.json';

/**
 * Does the content of that file hold a variant? Deleting the last one leaves an empty list
 * there, because the storage cannot delete a single file. Anything unexpected counts as
 * variants, because it may be damaged work of the user.
 */
export const hasVariants = (raw: unknown): boolean => {
  const variants = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>).variants : undefined;
  return !(Array.isArray(variants) && variants.length === 0);
};

/** The later of two times in epoch ms; NaN stands for an unknown one and loses. */
export const laterOf = (a: number, b: number): number => (Number.isNaN(a) || b > a ? b : a);

/**
 * When a variant was last saved, in epoch ms; NaN when the content does not say. Saving one
 * does not touch the session of the map, so its date alone may be weeks older.
 */
export const variantsChangedMs = (raw: unknown): number => {
  const variants = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>).variants : undefined;
  return (Array.isArray(variants) ? variants : [])
    .map((variant: { savedAt?: unknown } | null) => Date.parse(String(variant?.savedAt)))
    .reduce(laterOf, NaN);
};
