import { METRES_PER, unitsOf, type Discipline, type LengthUnit } from '@airq/shared-discipline'
import { MAX_MARGIN_NM, SHEET_DEFAULTS } from './types'

/**
 * The unit the free margin of a sheet is chosen and named in, by the unit of lengths of the
 * discipline. What is stored stays in nautical miles whatever is shown (`marginNm`), so that
 * a sheet reads the same in every version of the app and every discipline.
 */
export interface MarginUnit {
  readonly name: LengthUnit
  /** The least that the margin can be changed by. */
  readonly step: number
  /** The numbers under the slider. */
  readonly marks: readonly number[]
  /** What a new sheet has: a whole number in every unit. */
  readonly usual: number
}

const MARGIN_UNITS: Record<LengthUnit, MarginUnit> = {
  NM: { name: 'NM', step: 0.5, marks: [0, 2, 4, 6, 8, 10], usual: SHEET_DEFAULTS.marginNm },
  km: { name: 'km', step: 1, marks: [0, 5, 10, 15], usual: 4 },
}

export const marginUnitOf = (discipline: Discipline): MarginUnit => MARGIN_UNITS[unitsOf(discipline).length]

const inUnit = (marginNm: number, { name }: MarginUnit): number => (marginNm * METRES_PER.NM) / METRES_PER[name]

/** The stored margin in the unit on screen, to one decimal place: 2 NM from another discipline are 3.7 km. */
export const marginShown = (marginNm: number, unit: MarginUnit): number => Math.round(inUnit(marginNm, unit) * 10) / 10

/** A margin chosen on screen as it is stored. */
export const marginStored = (shown: number, { name }: MarginUnit): number => (shown * METRES_PER[name]) / METRES_PER.NM

/** The widest margin that can be chosen, in the unit on screen. */
export const maxMarginShown = (unit: MarginUnit): number => Math.floor(inUnit(MAX_MARGIN_NM, unit) / unit.step) * unit.step
