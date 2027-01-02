// Which signs on the ground a discipline uses. One list of types for all of them
// (`GROUND_MARKER_TYPES`), because a sign stays on the map when the discipline changes.

import type { Discipline } from '@airq/shared-discipline'
import { DEFAULT_GROUND_MARKER_TYPE, GROUND_MARKER_TYPES, type GroundMarkerType } from '../types/markers'

/**
 * The letters of the LAA catalogue (art. 2.8.7(e)). They only mark turning points. T and X
 * are left out on purpose: airfields use them for the landing direction and its ban.
 */
export const LAA_LETTERS = [
  'LETTER_E', 'LETTER_F', 'LETTER_K', 'LETTER_M', 'LETTER_N', 'LETTER_V', 'LETTER_Z',
] as const satisfies readonly GroundMarkerType[]

/**
 * The nine symbols of the LAA catalogue, in its order. They are only searched for along the
 * track. Eight have the shape of an FAI sign and share its type: a triangle, a bar over two
 * posts, two bars over a slanted one, a bar over a roof, a triangle with a bar under it, a
 * post on two bars, three posts, and a triangle with a bar over it. Only HASH is new.
 */
export const LAA_SYMBOLS = [
  'SMALL_TRIANGLE', 'PI', 'SLANTED_CROSS',
  'CROSSED_LEGS', 'TRIANGLE_ON_LINE', 'PERPENDICULAR',
  'THREE_BARS', 'HASH', 'TRIANGLE',
] as const satisfies readonly GroundMarkerType[]

const LAA: readonly GroundMarkerType[] = [...LAA_LETTERS, ...LAA_SYMBOLS]

/** Signs no FAI list has. Versions of the app up to 2.31.17 do not know them. */
export const LAA_ONLY: readonly GroundMarkerType[] = ['LETTER_M', 'LETTER_N', 'LETTER_V', 'LETTER_Z', 'HASH']

const FAI: readonly GroundMarkerType[] = GROUND_MARKER_TYPES.filter(type => !LAA_ONLY.includes(type))

/** The signs to choose from, in the order of the menu. */
export const signsOf = (discipline: Discipline): readonly GroundMarkerType[] => (discipline === 'ul' ? LAA : FAI)

/** The sign a newly placed one starts as: the first searched for, a letter would mean a turning point. */
export const firstSignOf = (discipline: Discipline): GroundMarkerType =>
  (discipline === 'ul' ? 'SMALL_TRIANGLE' : DEFAULT_GROUND_MARKER_TYPE)

export const isLaaLetter = (type: GroundMarkerType): boolean => (LAA_LETTERS as readonly GroundMarkerType[]).includes(type)
export const isLaaSign = (type: GroundMarkerType): boolean => LAA.includes(type)
