/**
 * Shared API type definitions to prevent interface drift across components
 */

import type { Photo } from './index';

// `pick` retained for back-compat with candidates created before the
// pick/track split (A3, 2026-05-30); useMapPicksSync normalizes an incoming
// legacy `pick` to `pick-track` so a candidate always carries an explicit
// category after crossing the handoff.
export type CandidateFlag = 'pick' | 'pick-track' | 'pick-turning' | 'neutral' | 'reject';

/**
 * Result of a photo-add operation (`addPhotosToSet`, `addPhotosToTurningPoint`).
 * Discriminated union so callers can react specifically to smart-drop routing
 * vs. error paths without sniffing `result === undefined` (PR #62 review IMP-6).
 *
 * The hook still calls `setError` on the `err` arm for the global Alert
 * banner; the returned result is for callers that want to react more
 * specifically (toast on tray-routing, dialog on over-capacity, etc.).
 */
export type AddPhotosResult =
  | { kind: 'ok'; routedTo: 'slot' | 'tray'; count: number }
  | { kind: 'err'; reason: 'no-competition' | 'over-capacity' | 'unknown'; message: string };

// `capturedAt` is the EXIF source; `subjectAt` is the user-placed marker coord that flows to the answer sheet. See docs/photo-map-culling/implementation-plan.md Phase 0.
export interface ApiPhotoGps {
  capturedAt?: { lng: number; lat: number; altitude?: number };
  subjectAt?: { lng: number; lat: number };
  timestamp?: string;
}

export interface ApiPhoto {
  id: string;
  sessionId: string; // Required for image cache and API consistency
  url: string;
  filename: string;
  canvasState: Photo['canvasState']; // Inherits from main Photo type
  /**
   * Letter or number the MAP gave the photo, `''` = none. The editor only shows
   * it (`applyMapLabels`). What is printed comes from `computeSheetLabels`, which
   * also names the photos without one. Older sessions may store a `labelUpdatedAt`
   * next to it; nothing reads it.
   */
  label: string;
  uploadedAt?: string; // Optional for backward compatibility
  /**
   * Triage flag — meaningful only while the photo lives in the candidates
   * pool. Cleared on promotion to a slot, defaulted to `'pick'` on demotion
   * from a slot back to the tray. See docs/CANDIDATE_PHOTOS.md.
   */
  flag?: CandidateFlag;
  gps?: ApiPhotoGps;
  /**
   * SHA-1 hex of the original file bytes (ADR-020). Set when a photo is
   * imported via the editor's "Add photos" path so re-importing the same file
   * is skipped instead of creating a duplicate. Absent on map-handoff (`pm-`)
   * photos — the handoff doesn't carry a hash — and on legacy data.
   */
  contentHash?: string;
  /**
   * True for a synthetic "no photo" cell that occupies a turning-point slot so
   * the SP/TP/FP numbering of the surrounding photos stays correct when a photo
   * is genuinely missing. Has NO image bytes (`url: ''`, no OPFS file). Rendered
   * as a blank labeled frame in the editor and as a blank labeled cell in the
   * PDF (never aborts the export). Absent/false on every real photo.
   */
  isPlaceholder?: boolean;
  /**
   * True while the photo waits in the tray because precision flying has no set 2
   * (`returnSet2ToTray`). The map sync removes tray photos the map no longer
   * sends; this one was already placed on a sheet, so it must not be thrown away
   * for that. Cleared, like `flag`, when the photo is placed again.
   */
  returnedFromSet2?: boolean;
}

export interface ApiPhotoSet {
  title: string;
  photos: ApiPhoto[];
}

export interface CandidatePool {
  photos: ApiPhoto[];
}

/**
 * What the map said about one photo in the last sync, and what of it was carried out.
 * WHY: without it every sync looked like a new wish, and undid what the user had done
 * by hand in the editor (2026-12-29). See `utils/mapSyncRules.ts`.
 */
export interface MapPickMemory {
  photoId: string;
  /** Whether the map sent it. False is kept for photos that are still here. */
  sent: boolean;
  /** The sheet the map wants it on. Absent = the map leaves it to the editor. */
  wanted?: 'set1' | 'set2';
  /** The last such wish that was carried out, or that the user has answered by hand. */
  applied?: 'set1' | 'set2';
}

export interface ApiPhotoSession {
  id: string;
  version: number;
  createdAt: string; // ISO date string from API
  updatedAt: string; // ISO date string from API
  mode: 'track' | 'turningpoint';
  competition_name: string;
  sets: {
    set1: ApiPhotoSet;
    set2: ApiPhotoSet;
  };
  /**
   * Slotless workspace pool of photos the user is still triaging. Photos here
   * never appear in the PDF; the export logic in `buildPdfSets` reads `sets`
   * only. Global (not per-mode) — see docs/CANDIDATE_PHOTOS.md "Data model".
   */
  candidates?: CandidatePool;
  // Mode-specific photo storage for separate track/turning point collections
  setsTrack?: {
    set1: ApiPhotoSet;
    set2: ApiPhotoSet;
  };
  setsTurning?: {
    set1: ApiPhotoSet;
    set2: ApiPhotoSet;
  };
  /**
   * Page orientation for the printed answer sheet: 3x3 landscape or 2x5
   * portrait. Written by `usePhotoSessionOPFS.updateLayoutMode` and read all
   * over `AppApi`, but it was never declared here — `AppApi` reached it through
   * an `as any` on the whole hook result and the writer cast the spread. Both
   * casts are gone, so this has to be honest.
   *
   * Optional because sessions created before the portrait layout existed do not
   * carry it; readers treat absent as landscape (the historical default).
   */
  layoutMode?: 'landscape' | 'portrait';
  /**
   * Letters in use on the map as of the last sync, also by photos that are not
   * here (neutral ones). The answer sheet has a line for each of them, so the
   * editor must not print one on a photo of its own. Absent before the first sync.
   */
  mapLabels?: string[];
  /**
   * The same for markers of the map WITHOUT a photo. Kept apart from `mapLabels`: a
   * photo added here by hand may be the photo of such a marker, so it may get that
   * letter (docs/CANDIDATE_PHOTOS.md). Absent = the map has not said yet.
   */
  mapMarkerLabels?: string[];
  /**
   * Ids of map photos without a distance in the answer sheet (turning-point photos),
   * as of the last sync. One of them can lie on a track sheet, when it was changed
   * on the map after it had been placed.
   */
  mapNotMeasured?: string[];
  /**
   * Photos from the map the user removed here while the map keeps sending them. They
   * are not imported again, and can be returned to Candidates with their edits
   * (2026-12-29). Stored with `url: ''`; not printed and not shown. Absent = none.
   */
  removedMapPhotos?: ApiPhoto[];
  /** Absent in sessions from before 2026-12-29, until the next sync with the map. */
  mapPicks?: MapPickMemory[];
}
