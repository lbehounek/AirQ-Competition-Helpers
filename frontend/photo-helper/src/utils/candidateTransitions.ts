/**
 * Pure session-level transitions for the candidate pool.
 *
 * These helpers compute the next session state for promote / demote / swap /
 * flag operations without touching React, OPFS, or blob URLs. The hooks call
 * them and then run the result through their normal persistence path, so the
 * branching logic is unit-testable and stays consistent across the two hook
 * implementations (`useCompetitionSystem`, `usePhotoSessionOPFS`).
 *
 * Contract — see docs/CANDIDATE_PHOTOS.md "Drag/drop interactions":
 *   - promote: tray → empty slot. Clears flag.
 *   - swap:    tray → occupied slot. Displaced slot photo enters tray as a pick.
 *              Two photos on the sheets, and several at once: `utils/movePhotos`.
 *   - demote:  slot → tray. Photo enters tray as a pick (was good enough to slot).
 *   Which pick: see `flagOnReturn`.
 *   - setFlag: tray photo flag transition.
 */

import { PM_PHOTO_ID_PREFIX } from '@airq/shared-handoff';
import type { ApiPhoto, ApiPhotoSession, ApiPhotoSet, CandidateFlag } from '../types/api';
import { getGridCapacity } from './getGridCapacity';
import { isRemovedMapPhoto } from './mapSyncRules';
import { addFromMap, endRemovalFromOtherKind, pointsOnRoute, withoutTrayKeys } from './mapWaiting';

type SetKey = 'set1' | 'set2';

const emptyModeSets = (): { set1: ApiPhotoSet; set2: ApiPhotoSet } => ({
  set1: { title: '', photos: [] },
  set2: { title: '', photos: [] },
});

/** The session as a new version, after any edit. */
export const bumpVersion = (s: ApiPhotoSession): ApiPhotoSession => ({
  ...s,
  version: s.version + 1,
  updatedAt: new Date().toISOString(),
});

/**
 * The session with the sheets on screen copied into the stored ones of its mode, or a
 * change of the mode and back would bring the old state back.
 */
export const mirrored = (s: ApiPhotoSession): ApiPhotoSession =>
  ({ ...s, [s.mode === 'track' ? 'setsTrack' : 'setsTurning']: s.sets });

const getCandidatePhotos = (s: ApiPhotoSession): ApiPhoto[] =>
  s.candidates?.photos ?? [];

/**
 * Flag of a photo going from a slot back to the tray. The user's own photos become
 * a plain 'pick'. A map photo gets the category of the sheet it leaves, as when the
 * import finds no room for it: with a plain 'pick' it would stop counting among
 * the turning points missing on the sheet (`findWaitingTurningPhotos`) until the
 * next sync with the map, which also corrects it if the map says otherwise.
 * What the last sync already said wins over the sheet: a photo changed to a turning
 * point on the map is taken off the TRACK sheet, and it is the turning-point sheet
 * that misses it from then on.
 */
export const flagOnReturn = (photo: ApiPhoto, session: ApiPhotoSession): CandidateFlag => {
  if (!photo.id.startsWith(PM_PHOTO_ID_PREFIX)) return 'pick';
  if (session.mapNotMeasured?.includes(photo.id)) return 'pick-turning';
  return session.mode === 'turningpoint' ? 'pick-turning' : 'pick-track';
};

/**
 * A photo the user moves from a sheet on screen to the tray. A map photo also remembers
 * that it was his decision, so that the sync leaves it there (`utils/mapWaiting`).
 */
const putAside = (photo: ApiPhoto, session: ApiPhotoSession): ApiPhoto => ({
  ...photo,
  flag: flagOnReturn(photo, session),
  ...(photo.id.startsWith(PM_PHOTO_ID_PREFIX) ? { keptOff: session.mode } : {}),
});

/**
 * Promote a candidate photo into a slot. If the slot index is currently
 * occupied, the existing slot photo is swapped back to the candidate pool as
 * a pick (it was committed once, so likely a strong fallback).
 *
 * If `slotIndex` is past the end of the current array, the photo is appended.
 * The caller is responsible for ensuring the resulting slot count does not
 * exceed `getGridCapacity` — typically the slot-renderer prevents drops past
 * `capacity` and this helper trusts that gate.
 */
export function promoteCandidateToSlot(
  session: ApiPhotoSession,
  candidateId: string,
  setKey: SetKey,
  slotIndex: number,
): ApiPhotoSession {
  const candidates = getCandidatePhotos(session);
  const candidate = candidates.find((p) => p.id === candidateId);
  if (!candidate) return session;

  const remainingCandidates = candidates.filter((p) => p.id !== candidateId);
  // Clear flag on entering a slot — flag is a tray-only concept.
  const promoted: ApiPhoto = withoutTrayKeys(candidate);

  const set = session.sets[setKey];
  const photos = [...set.photos];

  if (slotIndex >= 0 && slotIndex < photos.length) {
    // Swap: displaced slot photo returns to the tray as a pick.
    const displaced = photos[slotIndex];
    photos[slotIndex] = promoted;
    // A "no photo" cell has no picture and only held the place: it is gone now. It used to
    // turn up in the tray as a photo that cannot be shown (2026-12-31).
    const demoted = displaced.isPlaceholder ? [] : [putAside(displaced, session)];
    return bumpVersion({
      ...session,
      sets: { ...session.sets, [setKey]: { ...set, photos } },
      // Damaged data had the displaced photo in the tray already; it must not be there twice.
      candidates: { photos: [...remainingCandidates.filter((p) => p.id !== displaced.id), ...demoted] },
    });
  }

  // Empty slot at the end (or past the end — clamp to append).
  photos.splice(Math.min(slotIndex, photos.length), 0, promoted);
  return bumpVersion({
    ...session,
    sets: { ...session.sets, [setKey]: { ...set, photos } },
    candidates: { photos: remainingCandidates },
  });
}

/**
 * Insert a "no photo" placeholder into a set at `slotIndex`, pushing later
 * photos down so a missing turning-point photo can hold its position and keep
 * the SP/TP/FP numbering correct. Index is clamped to [0, length]. Mirrors the
 * new `sets` into the active mode bucket (`setsTrack`/`setsTurning`) like the
 * other slot mutations, so a mode-switch round-trip preserves it. Pure — the
 * caller persists the result. The placeholder is built by `createPlaceholderPhoto`.
 */
export function insertPlaceholderIntoSet(
  session: ApiPhotoSession,
  setKey: SetKey,
  slotIndex: number,
  placeholder: ApiPhoto,
): ApiPhotoSession {
  const set = session.sets[setKey];
  const photos = [...set.photos];
  photos.splice(Math.max(0, Math.min(slotIndex, photos.length)), 0, placeholder);
  const nextSets = { ...session.sets, [setKey]: { ...set, photos } };
  const next = bumpVersion({ ...session, sets: nextSets });
  const modeKey = session.mode === 'track' ? 'setsTrack' : 'setsTurning';
  (next as unknown as Record<string, unknown>)[modeKey] = nextSets;
  return next;
}

/** Take a "no photo" cell off a sheet; the photos behind it move up. */
export function removePlaceholder(session: ApiPhotoSession, setKey: SetKey, placeholderId: string): ApiPhotoSession {
  const set = session.sets[setKey];
  const photos = set.photos.filter(p => p.id !== placeholderId || !p.isPlaceholder);
  if (photos.length === set.photos.length) return session;
  return bumpVersion({ ...session, sets: { ...session.sets, [setKey]: { ...set, photos } } });
}

/**
 * Demote a slot photo back to the tray, flagged as a pick (`flagOnReturn`) — the
 * photo was committed to a slot once, so it's likely a strong candidate the user
 * is reconsidering rather than a fresh neutral upload.
 */
export function demoteSlotToCandidate(
  session: ApiPhotoSession,
  setKey: SetKey,
  photoId: string,
): ApiPhotoSession {
  const set = session.sets[setKey];
  const photo = set.photos.find((p) => p.id === photoId);
  if (!photo) return session;
  // Placeholders never enter the candidate tray — they have no image bytes and
  // exist only to hold a turning-point slot position. Demoting one would create
  // a tray entry with a dead url. Ignore the request.
  if (photo.isPlaceholder) return session;

  const remainingSlotPhotos = set.photos.filter((p) => p.id !== photoId);
  const demoted = putAside(photo, session);

  return bumpVersion({
    ...session,
    sets: { ...session.sets, [setKey]: { ...set, photos: remainingSlotPhotos } },
    // Once, also when it was there already, see `photosOnScreen`.
    candidates: { photos: [...getCandidatePhotos(session).filter(p => p.id !== photoId), demoted] },
  });
}

export function setCandidateFlag(
  session: ApiPhotoSession,
  photoId: string,
  flag: CandidateFlag,
): ApiPhotoSession {
  const photos = getCandidatePhotos(session);
  const idx = photos.findIndex((p) => p.id === photoId);
  if (idx === -1) return session;
  const next = [...photos];
  next[idx] = { ...next[idx], flag };
  return bumpVersion({ ...session, candidates: { photos: next } });
}

export function removeCandidate(
  session: ApiPhotoSession,
  photoId: string,
): ApiPhotoSession {
  const photos = getCandidatePhotos(session);
  if (!photos.some((p) => p.id === photoId)) return session;
  return bumpVersion({
    ...session,
    candidates: { photos: photos.filter((p) => p.id !== photoId) },
  });
}

export function clearAllCandidates(session: ApiPhotoSession): ApiPhotoSession {
  if (!session.candidates || session.candidates.photos.length === 0) return session;
  return bumpVersion({ ...session, candidates: { photos: [] } });
}

export function updateCandidateCanvasState(
  session: ApiPhotoSession,
  photoId: string,
  canvasState: Partial<ApiPhoto['canvasState']>,
): ApiPhotoSession {
  const photos = getCandidatePhotos(session);
  const idx = photos.findIndex((p) => p.id === photoId);
  if (idx === -1) return session;
  const next = [...photos];
  next[idx] = {
    ...next[idx],
    canvasState: { ...next[idx].canvasState, ...canvasState },
  };
  return bumpVersion({ ...session, candidates: { photos: next } });
}

/** Where a photo is among what the user sees now: on a sheet, in Candidates, or nowhere (null). */
export const findPhoto = (session: ApiPhotoSession, photoId: string): SetKey | 'candidates' | null =>
  (['set1', 'set2'] as const).find(key => session.sets?.[key]?.photos?.some(p => p.id === photoId))
  ?? (getCandidatePhotos(session).some(p => p.id === photoId) ? 'candidates' : null);

/**
 * Store an edit of one photo, wherever the photo is NOW. The same session when it is
 * nowhere. The caller cannot name the place: a sync from the map may have moved the
 * photo since the edit began, and the edit was then sent to the old place and lost
 * (2026-12-30).
 */
export function updateCanvasState(
  session: ApiPhotoSession,
  photoId: string,
  canvasState: Partial<ApiPhoto['canvasState']>,
): ApiPhotoSession {
  const place = findPhoto(session, photoId);
  if (place === null) return session;
  if (place === 'candidates') return updateCandidateCanvasState(session, photoId, canvasState);
  const photos = session.sets[place].photos.map(p =>
    (p.id === photoId ? { ...p, canvasState: { ...p.canvasState, ...canvasState } } : p));
  return bumpVersion({ ...session, sets: { ...session.sets, [place]: { ...session.sets[place], photos } } });
}

export interface RouteImportedPickResult {
  session: ApiPhotoSession;
  /**
   * Where the imported photo landed. 'tray' = both sets full (or set2 unavailable),
   * 'none' = the user has removed it, so it was not imported.
   */
  placement: SetKey | 'tray' | 'none';
  /**
   * A live `blob:` URL the caller should revoke. Set in these cases:
   *   1. The photo landed in an INACTIVE mode bucket — those buckets store
   *      photos with `url: ''` (regenerated from OPFS on mode-load, mirroring
   *      the sanitisation `updateSessionMode` already applies to the outgoing
   *      bucket), so the URL created at import time is now orphaned.
   *   2. The idempotency guard short-circuited (the id is already placed) —
   *      the URL minted for this duplicate attempt is redundant.
   *   3. The photo was not imported ('none').
   * A fresh active-set / tray placement keeps the live URL and returns
   * `undefined`.
   */
  revokeUrl?: string;
}

/**
 * Auto-route a freshly-imported map-corridors pick into the sets of its
 * discipline, instead of dropping it into the candidate tray. Counterpart to
 * the manual `promoteCandidateToSlot` flow, but driven by the `pick-track` /
 * `pick-turning` flag carried across the handoff (see useMapPicksSync).
 *
 * Fill policy: when the map designates a target sheet via `desiredSet`
 * (the user's set-break turning point, carried on `MapPickEntry.set`), the
 * photo goes into THAT sheet; if it's at capacity the photo overflows to the
 * candidate tray — never cross-spilled into the other sheet (that would
 * corrupt the before/after-break ordering). When `desiredSet` is absent (no
 * break chosen), the default `set1 → set2 → tray` spillover applies: set1
 * fills first, overflow into set2, both-full → tray. Precision discipline is
 * single-set, so `desiredSet` is ignored and set2 is skipped.
 *
 * Mode policy (decided with the user): never switch the user's active mode.
 * A pick for the discipline NOT currently shown is written into that mode's
 * bucket (`setsTrack` / `setsTurning`) silently — it surfaces when the user
 * switches to that discipline. A pick for the active discipline is written to
 * `session.sets` (visible immediately) and mirrored into the active bucket,
 * exactly like `promoteCandidateToSlot`.
 *
 * Pure: no blob-URL revocation or persistence here. The caller revokes
 * `revokeUrl` and runs the result through its normal persist path.
 */
export function routeImportedPickIntoSets(
  session: ApiPhotoSession,
  photo: ApiPhoto,
  targetMode: 'track' | 'turningpoint',
  isPrecision: boolean,
  desiredSet?: 'set1' | 'set2',
): RouteImportedPickResult {
  const active = session.mode === targetMode;
  const bucketKey = targetMode === 'track' ? 'setsTrack' : 'setsTurning';

  // Source of truth for the target discipline's sets: the live `sets` when
  // it's the active mode, otherwise the persisted mode bucket.
  const working = active
    ? session.sets
    : (session[bucketKey] ?? emptyModeSets());

  // Idempotency by id — counterpart to the filter-then-readd dedup in
  // `addExistingCandidate`. This helper APPENDS, so a rapid re-sync whose
  // `placedIds` / candidates snapshot predates a still-uncommitted placement
  // (mount run + a `visibilitychange` run, before React recomputes the memo)
  // could call us twice for the same `pm-` id and duplicate the photo in a
  // set or the tray. The live session we receive (published synchronously to
  // the ref before persist, see useCompetitionSystem.updateCurrentCompetition)
  // already reflects the prior placement, so short-circuit and let the caller
  // revoke the redundant blob URL minted for this duplicate attempt.
  const inSet1 = working.set1.photos.some((p) => p.id === photo.id);
  const inSet2 = working.set2.photos.some((p) => p.id === photo.id);
  if (inSet1 || inSet2) {
    return { session, placement: inSet1 ? 'set1' : 'set2', revokeUrl: photo.url };
  }
  if (getCandidatePhotos(session).some((p) => p.id === photo.id)) {
    return { session, placement: 'tray', revokeUrl: photo.url };
  }
  // Removed by the user, possibly while this very sync was reading the picture
  // (2026-12-29). Decided here, on the live session, as everything about the import.
  if (isRemovedMapPhoto(session, photo.id)) {
    const back = endRemovalFromOtherKind(session, photo.id, targetMode);
    if (!back) return { session, placement: 'none', revokeUrl: photo.url };
    // The edits of the removed one, everything else as the map sends it today.
    const { url, filename, label, flag } = photo;
    return routeImportedPickIntoSets(back.session, { ...back.photo, url, filename, label, flag }, targetMode, isPrecision, desiredSet);
  }

  const capacity = getGridCapacity({
    mode: targetMode,
    layoutMode: (session as unknown as { layoutMode?: string }).layoutMode,
  }, isPrecision);
  const allowSet2 = !isPrecision;
  // Precision is single-sheet, so the map's `desiredSet` is meaningless there —
  // ignore it and fall back to the default fill (which skips set2 anyway).
  const effectiveDesired = !isPrecision && (desiredSet === 'set1' || desiredSet === 'set2')
    ? desiredSet
    : undefined;

  let target: RouteImportedPickResult['placement'];
  if (effectiveDesired) {
    // Map-designated sheet: place there if there's room, else overflow to the
    // tray — never cross-spill into the other sheet.
    target = working[effectiveDesired].photos.length < capacity ? effectiveDesired : 'tray';
  } else if ((working.set1.photos.length) < capacity) {
    target = 'set1';
  } else if (allowSet2 && working.set2.photos.length < capacity) {
    target = 'set2';
  } else {
    target = 'tray';
  }

  if (target === 'tray') {
    // Both sets full (or single-set precision overflow). Keep it in the
    // global candidate pool — flag preserved so the tray colours it and the
    // user can place it by hand. Live URL kept (the tray renders it).
    const trayPhoto: ApiPhoto = { ...photo, sessionId: session.id };
    return {
      session: bumpVersion({
        ...session,
        candidates: { photos: [...getCandidatePhotos(session), trayPhoto] },
      }),
      placement: 'tray',
    };
  }

  // Slot placement: flag is a tray-only concept — drop it on entering a set.
  const rest = withoutTrayKeys(photo);
  const slotPhoto: ApiPhoto = active
    ? { ...rest, sessionId: session.id }
    // Inactive bucket: store with empty URL like every other inactive-bucket
    // photo; OPFS bytes already exist (map-corridors wrote them) and the URL
    // is regenerated on the next mode switch.
    : { ...rest, sessionId: session.id, url: '' };

  const nextWorking = {
    ...working,
    [target]: {
      ...working[target],
      photos: addFromMap(working[target].photos, slotPhoto, targetMode, pointsOnRoute(session)),
    },
  };

  if (active) {
    // Visible immediately; mirror into the active bucket so a later mode
    // switch doesn't resurrect the pre-import state (same pattern as
    // promoteCandidateToSlot).
    const next: ApiPhotoSession = {
      ...session,
      sets: nextWorking,
    };
    (next as unknown as Record<string, unknown>)[bucketKey] = nextWorking;
    return { session: bumpVersion(next), placement: target };
  }

  // Inactive discipline: write only the bucket; leave the active view alone.
  const next: ApiPhotoSession = { ...session };
  (next as unknown as Record<string, unknown>)[bucketKey] = nextWorking;
  return {
    session: bumpVersion(next),
    placement: target,
    revokeUrl: photo.url,
  };
}
