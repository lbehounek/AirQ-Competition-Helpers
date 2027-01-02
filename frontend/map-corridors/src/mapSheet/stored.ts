import { readMapSheet } from '@airq/shared-project-file/mapSheet'
import type { MapSheet } from './types'

/**
 * The sheet in a stored value, or null when there is none or it cannot be used. Nothing else
 * of a competition depends on the sheet, so a damaged one, or one with a paper only a newer
 * version of the app knows, is left out and the competition opens as it is. The rules are
 * those of the project file, which reads the same field (shared-project-file/src/mapSheet.ts).
 */
export const readSheet = (value: unknown): MapSheet | null => readMapSheet(value)

/** Both are the same sheet, or both none. */
export const isSameSheet = (a: MapSheet | null, b: MapSheet | null): boolean =>
  a === b || (a !== null && b !== null && a.lng === b.lng && a.lat === b.lat && a.paper === b.paper && a.orientation === b.orientation && a.scale === b.scale && a.marginNm === b.marginNm)

/**
 * The field of a session for this sheet. No sheet leaves no field behind, so a competition
 * without one is stored exactly as before the sheet existed, and `mapSheet: null` never
 * overwrites what a spread put there.
 */
export const withSheet = (sheet: MapSheet | null): { mapSheet?: MapSheet } => (sheet ? { mapSheet: sheet } : {})
