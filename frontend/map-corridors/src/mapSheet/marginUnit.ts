import { NM_M } from './geometry'
import { MAX_MARGIN_NM } from './types'

/**
 * The unit the free margin of a sheet is chosen and named in: the one place to change for a
 * discipline flown in kilometres (`{ name: 'km', metres: 1000, step: 1, marks: [0, 5, 10, 15] }`).
 * What is stored stays in nautical miles whatever is shown (`marginNm`), so that a sheet
 * reads the same in every version of the app.
 */
export const MARGIN_UNIT = { name: 'NM', metres: NM_M, step: 0.5, marks: [0, 2, 4, 6, 8, 10] } as const

/** The stored margin in the unit on screen. */
export const marginShown = (marginNm: number): number => (marginNm * NM_M) / MARGIN_UNIT.metres

/** A margin chosen on screen as it is stored. */
export const marginStored = (shown: number): number => (shown * MARGIN_UNIT.metres) / NM_M

/** The widest margin that can be chosen, in the unit on screen. */
export const MAX_MARGIN_SHOWN = Math.floor(marginShown(MAX_MARGIN_NM) / MARGIN_UNIT.step) * MARGIN_UNIT.step
