// Single source of truth for the cross-app photo-map-culling handoff
// wire format. Both map-corridors and photo-helper import these types
// AND the runtime guards from here, eliminating the four-way drift the
// review of PR #64 flagged.
//
// File layout on disk (OPFS, per competition):
//   competitions/{compId}/map-picks.json          ← written by map-corridors
//
// Labels go one way, map → editor. Competitions from before 2026-12-29 may
// still contain photo-helper-picks.json, the former way back; nobody reads it.
//
// See:
//   ADR-005 — one-way map-picks.json
//   ADR-017 — flag lives in map-picks.json only
//   ADR-019 — upsert + delete semantics on read

export type {
  MapPickEntry,
  MapPicksFile,
  WireFlag,
} from './types';
export {
  MAP_PICKS_FILENAME,
  PM_PHOTO_ID_PREFIX,
  isWireFlag,
  isPickFlag,
  isMeasuredPhotoFlag,
  isMapPickEntry,
  isMapPicksFile,
  readPointOfName,
  type PointOfName,
  readOtherLabels,
  readMarkerLabels,
} from './guards';
export {
  whereEditorHolds,
  editorMayRestore,
  mapHolds,
  isMapSession,
  isEditorSession,
  DAMAGED_MAP_SESSION_PREFIX,
  type EditorHolding,
} from './photoHolders';
