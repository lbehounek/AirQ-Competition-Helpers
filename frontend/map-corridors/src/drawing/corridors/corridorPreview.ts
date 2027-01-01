import type { Feature, GeoJSON } from 'geojson'
import type { DisciplineConfig } from '@airq/shared-route-core'
import { MIN_POINTS, pointNames, type CourseDrawing, type DoneLeg, type SettledDrawing } from '@airq/shared-route-network'
import { courseOfDrawing } from '../../routeImport/courseOfDrawing'

/** What is shown of the corridors: their borders and the gates they begin at. */
export interface CorridorPreview { readonly left: readonly Feature[]; readonly right: readonly Feature[]; readonly gates: readonly Feature[] }

const featuresOf = (made: GeoJSON | null): readonly Feature[] => (made?.type === 'FeatureCollection' ? made.features : [])

/**
 * For each leg whether it has a gate; one too short for it has none, and the warnings name it
 * by its first point. Two points of a file can have one name ("TP 2" twice), so this asks with
 * the names every new drawing has, which are all different. Names change nothing else
 * (2027-01-01: the gate of a searched leg stayed and that of another one went).
 */
function legsWithGate(drawing: SettledDrawing, config: DisciplineConfig): boolean[] {
  const nameless = { ...drawing, points: drawing.points.map(({ id, at }) => ({ id, at })) }
  const { prepared } = courseOfDrawing(nameless, null, config)
  const without = new Set(prepared.ok ? prepared.warnings.flatMap((warning) => (warning.key === 'noGate' || warning.key === 'legTooShort' ? [warning.from] : [])) : [])
  return pointNames(nameless).slice(0, -1).map((name) => !without.has(name))
}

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
  const whole = { ...drawing, legs } satisfies SettledDrawing
  const { prepared } = courseOfDrawing(whole, null, config)
  if (!prepared.ok) return null
  const { route } = prepared, all = featuresOf(route.gates)
  const shown = { left: featuresOf(route.leftSegments), right: featuresOf(route.rightSegments) }
  if (drawing.legs.every(({ state }) => state === 'done')) return { ...shown, gates: all }
  // The gates are in the order of the legs that have one.
  const hasGate = legsWithGate(whole, config)
  const isKnown = drawing.legs.flatMap(({ state }, i) => (hasGate[i] ? [state === 'done'] : []))
  return { ...shown, gates: all.filter((_, i) => isKnown[i]) }
}
