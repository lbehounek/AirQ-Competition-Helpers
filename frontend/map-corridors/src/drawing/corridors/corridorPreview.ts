import type { Feature, GeoJSON } from 'geojson'
import type { DisciplineConfig } from '@airq/shared-route-core'
import { MIN_POINTS, pointNames, type CourseDrawing, type DoneLeg, type SettledDrawing } from '@airq/shared-route-network'
import { courseOfDrawing } from '../../routeImport/courseOfDrawing'

/** What is shown of the corridors: their borders and the gates they begin at. */
export interface CorridorPreview { readonly left: readonly Feature[]; readonly right: readonly Feature[]; readonly gates: readonly Feature[] }

const featuresOf = (made: GeoJSON | null): readonly Feature[] => (made?.type === 'FeatureCollection' ? made.features : [])

/**
 * The corridors and gates a drawing will have as a course, null while it is none. For a
 * drawing that can be used they are exactly those that will be stored. A leg still without a
 * way counts as one without a corridor, and its gate is left out: where that will be, nobody
 * knows before the way is found. No leg changes the corridor of another.
 *
 * What a replaced course carries over (notes, areas) is left out, it has no part in this.
 */
export function corridorPreview(drawing: CourseDrawing, config: DisciplineConfig): CorridorPreview | null {
  if (drawing.points.length < MIN_POINTS) return null
  const legs = drawing.legs.map((leg): DoneLeg => (leg.state === 'done' ? leg : { along: 'straight', state: 'done', scenic: true, line: leg.line }))
  const { prepared } = courseOfDrawing({ ...drawing, legs } satisfies SettledDrawing, null, config)
  if (!prepared.ok) return null
  const { route, warnings } = prepared, names = pointNames(drawing)
  // The gates are in the order of the legs, and a leg too short for one is in the warnings.
  const withoutGate = new Set(warnings.flatMap((warning) => (warning.key === 'noGate' || warning.key === 'legTooShort' ? [warning.from] : [])))
  const isKnown = drawing.legs.flatMap(({ state }, i) => (withoutGate.has(names[i]) ? [] : [state === 'done']))
  return {
    left: featuresOf(route.leftSegments), right: featuresOf(route.rightSegments),
    gates: featuresOf(route.gates).filter((_, i) => isKnown[i]),
  }
}
