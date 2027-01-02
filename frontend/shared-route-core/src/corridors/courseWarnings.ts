import type { LengthUnit } from '@airq/shared-discipline'

/**
 * What the corridor builder wants the user to check on the map. A key with values
 * instead of a finished sentence: the sentences used to be English in the Czech
 * application as well, and they are the ones that say a map must not be trusted
 * (2026-12-28). Each key has its text under `courseWarning` in the locales.
 */
export type CourseWarning = (
  | { key: 'noPoints' | 'noGeometry' }
  /** The file says which line is which leg, but that does not fit its points: the legs were guessed. */
  | { key: 'wrongLegs' }
  | { key: 'skippedPoint' | 'noTrack' | 'interrupted' | 'dashed' | 'gateBeyond' | 'notBuilt'; from: string; to: string }
  | { key: 'legTooShort'; from: string; to: string; gate: number }
  | { key: 'gateMoved'; from: string; to: string; gate: number; leg: string; moved: string }
  | { key: 'noGate'; from: string; gate: number }
  | { key: 'gateFarFromLabel'; name: string; distance: number; limit: number }
  | { key: 'noGateLine'; name: string; limit: number }
  | { key: 'unrecognised'; count: number; names: string }
  | { key: 'dashesJoined'; count: number; length: string; total: string }
  | { key: 'gaps'; count: number }
  /** The legs are straight lines, because looking for them among so many lines would freeze the page. */
  | { key: 'tooManyLines'; count: number }
  /** The builder threw; `error` is its own technical message. */
  | { key: 'failed'; error: string }
) & {
  /** What `gate`, `leg` and `moved` are in. Missing = nautical miles, as in the texts for FAI. */
  unit?: 'km'
}

/** The unit for a warning with distances. Nothing for miles, so that FAI warnings stay what they were. */
export const unitOfWarning = (unit: LengthUnit): { unit?: 'km' } => (unit === 'km' ? { unit } : {})

/** The sentence for a warning, in the language of `t`. */
export const courseWarningText = (
  t: (key: string, params?: Record<string, string | number>) => string,
  { key, ...values }: CourseWarning,
): string => t(`courseWarning.${key}`, 'gate' in values ? { ...values, unit: values.unit ?? 'NM' } : values)
