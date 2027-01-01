/**
 * Shared parser for the in-app drag payload exchanged between `PhotoGridApi`
 * and `CandidateTray`. Centralised so the strict literal-union check on
 * `setKey` (defense against `__proto__`-style prototype pollution via JSON
 * keys) lives in ONE place rather than being duplicated across both
 * components — see PR #62 review G3.
 *
 * Wire format (MIME `application/x-airq-photo`):
 *   { kind: 'slot', setKey: 'set1' | 'set2', index: number, photoId: string, photoIds?: string[] }
 *   { kind: 'tray', photoId: string, photoIds?: string[] }
 *
 * `photoIds` = several photos selected at once and dragged by one of them; without it only
 * `photoId` is dragged. See `draggedIds`.
 *
 * `null` return signals "not a recognised payload": malformed JSON, missing
 * fields, wrong types, or `setKey` not in the literal union. Callers MUST
 * fall through to their default (files, or nothing) on null.
 */

export type DragPayload =
  | { kind: 'slot'; setKey: 'set1' | 'set2'; photoId: string; index: number; photoIds?: string[] }
  | { kind: 'tray'; photoId: string; photoIds?: string[] };

/** All photos of a drag, the grabbed one among them. */
export const draggedIds = (payload: DragPayload): readonly string[] => payload.photoIds ?? [payload.photoId];

const SET_KEY_UNION: ReadonlyArray<'set1' | 'set2'> = ['set1', 'set2'];

/**
 * Slot indices and photo IDs must be sane positive integers. The bound of
 * 1000 is far above any realistic per-set grid (max is 10) but cheap to
 * check — rejects NaN, Infinity, negative, float, and absurd values.
 * Without this guard, a hostile payload with `index: NaN` flows into
 * array indexing in `candidateTransitions.promoteCandidateToSlot` and
 * downstream pure helpers, where `>=` / `<` comparisons against NaN
 * silently fall to the append branch (PR #62 review I5).
 */
const MAX_REASONABLE_INDEX = 1000;
function isValidIndex(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n >= 0 && n < MAX_REASONABLE_INDEX;
}

function isNonEmptyString(s: unknown): s is string {
  return typeof s === 'string' && s.length > 0;
}

/** `photoIds` of a payload when they are what they should be; nothing otherwise. */
function severalIds(photoIds: unknown, photoId: string): { photoIds?: string[] } {
  return Array.isArray(photoIds) && photoIds.every(isNonEmptyString) && photoIds.includes(photoId) ? { photoIds } : {};
}

export function parseDragPayload(raw: string | null | undefined): DragPayload | null {
  if (!raw) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    // Logged so a misbehaving drag source is debuggable in devtools without
    // needing to source-patch (PR #62 review I5). Return null so callers
    // fall through to their non-internal-payload path.
    console.warn('parseDragPayload: malformed drag payload', raw, err);
    return null;
  }
  if (!parsed || typeof parsed !== 'object') return null;
  const p = parsed as { kind?: unknown; setKey?: unknown; photoId?: unknown; index?: unknown; photoIds?: unknown };

  if (p.kind === 'tray' && isNonEmptyString(p.photoId)) {
    return { kind: 'tray', photoId: p.photoId, ...severalIds(p.photoIds, p.photoId) };
  }

  // Strict literal-union check: must be exactly 'set1' or 'set2', NOT any
  // arbitrary string. Without this guard, a payload with `setKey: '__proto__'`
  // would later be used as an index into `session.sets[setKey]`, polluting
  // or crashing downstream code (PR #62 review I5).
  if (
    p.kind === 'slot' &&
    isNonEmptyString(p.photoId) &&
    isValidIndex(p.index) &&
    SET_KEY_UNION.includes(p.setKey as 'set1' | 'set2')
  ) {
    return {
      kind: 'slot',
      setKey: p.setKey as 'set1' | 'set2',
      photoId: p.photoId,
      index: p.index,
      ...severalIds(p.photoIds, p.photoId),
    };
  }

  return null;
}

/**
 * Serialise a drag payload for `dataTransfer.setData`. Counterpart to
 * `parseDragPayload`; centralising both directions guarantees round-trip
 * compatibility under refactoring.
 */
export function serializeDragPayload(payload: DragPayload): string {
  return JSON.stringify(payload);
}

export const DRAG_PAYLOAD_MIME = 'application/x-airq-photo';
