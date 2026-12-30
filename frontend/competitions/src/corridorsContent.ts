// What a stored map session says about the user's work. On its own, without imports,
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
