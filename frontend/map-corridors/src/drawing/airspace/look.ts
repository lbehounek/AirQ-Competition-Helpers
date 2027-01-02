// How airspace looks, in one place: the map (areaLayers.ts) and the legend in the choice
// (AreaSwatch.tsx) both draw from here, so the legend cannot show anything but the map.
import type { AirspaceGroup } from './groups'

/**
 * The outline of a kind: its width in pixels and its dashes in multiples of that width, none
 * for a full line. Every kind has another line, because colour alone does not reach everyone.
 */
export const LINES: Record<AirspaceGroup, { width: number; dash?: readonly number[] }> = {
  forbidden: { width: 2.6 },
  controlled: { width: 1.5 },
  temporary: { width: 1.7, dash: [6, 2.5] },
  airfield: { width: 1.7, dash: [1.2, 1.8] },
  sport: { width: 1.7, dash: [6, 2, 1.2, 2] },
}

/** The soft band on the inner side of an outline: how see-through it is, alone and when the area is marked. */
export const BAND = { opacity: 0.17, marked: 0.32 }

/** The light under the outline of a marked area, as of a highlighter. */
export const GLOW = { width: 5.5, opacity: 0.28 }

/** A prohibited area: the one fill on the map, light enough to read the towns under it. */
export const PROHIBITED = { fill: 0.1, hatch: 0.55 }

/**
 * What a prohibited area gets more on a dark picture of the Earth from above, where the dark
 * red tint and hatching were nearly lost in the forests (2027-01-02): a veil of white under
 * the tint, a stronger hatching, and a light edge of this width in pixels on both sides of
 * each of its lines. A light map gets none of it and stays as calm as it was.
 */
export const ON_DARK = { veil: 0.16, hatch: 0.9, edge: { width: 1, opacity: 0.8 } }

/** The hatching of a prohibited area: one thin line every `step` pixels, rising to the right. */
export const HATCH = { step: 12, width: 1 }
