import { SHEET_MAX_MARGIN_NM, SHEET_ORIENTATIONS, SHEET_PAPERS } from '@airq/shared-project-file/mapSheet'

/** The sizes of paper a sheet can have; the list is where the stored sheet is described. */
export const PAPERS = SHEET_PAPERS
export type Paper = typeof PAPERS[number]

export const ORIENTATIONS = SHEET_ORIENTATIONS
export type Orientation = typeof ORIENTATIONS[number]

/** The scales on offer, as the number after "1 :". The first is the one of the Czech aeronautical chart. */
export const SCALES = [200_000, 250_000, 100_000, 50_000] as const

/** The widest band along the edge that can be asked to stay free, in nautical miles. */
export const MAX_MARGIN_NM = SHEET_MAX_MARGIN_NM

/**
 * A sheet of paper laid on the map: everything that is stored of it. Its corners and its
 * size on the ground are computed (geometry.ts), so that they can never disagree with this.
 */
export interface MapSheet {
  /** The middle of the printed map. */
  readonly lng: number
  readonly lat: number
  readonly paper: Paper
  readonly orientation: Orientation
  /** 200000 for 1 : 200 000. */
  readonly scale: number
  /** How far from the edge of the map the points of the course should stay; 0 for no such band. */
  readonly marginNm: number
}

/** What a new sheet has until the user says otherwise. */
export const SHEET_DEFAULTS = { paper: 'a4', scale: 200_000, marginNm: 2 } as const satisfies Partial<MapSheet>
