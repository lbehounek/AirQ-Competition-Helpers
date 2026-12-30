import type { Feature, FeatureCollection, GeoJSON, Geometry, Position } from 'geojson'
import { distanceM } from '../legOptions.ts'
import type { LngLat } from '../network.ts'
import { creditOf } from './credits.ts'
import { featuresOf, isDeclared, LEG_PROPERTY } from './declaredLegs.ts'
import { nearestOnLine, samePlace } from './line.ts'
import { isCoursePointName, pointNames } from './names.ts'
import type { CourseDrawing, Line, SettledDrawing } from './types.ts'

/** The course a drawing replaces, and the drawing that belongs to it as it is now. */
export interface ReplacedCourse { readonly geojson: GeoJSON; readonly drawing: CourseDrawing }

export interface CourseFromDrawing {
  /** The course for the computation: waypoints, declared legs, and what was carried over. */
  readonly geojson: FeatureCollection
  /**
   * How many lines of the replaced course are in none of its legs and were left out: borders,
   * notes, arrows. The old legs themselves are not counted, nor gates that no longer hold.
   */
  readonly leftOutLines: number
}

/** Up to this total length a line of three vertices is a gate, as in `isTpGatePerpendicular` of shared-route-core. */
const GATE_MAX_M = 3000
/** A gate belongs to the point nearest to its middle; that can lie this far beside the track. */
const GATE_OF_POINT_M = 500
/**
 * A waypoint was computed as the crossing of its gate with the track, so it lies on the gate
 * but for rounding. One beside its gate (CP 9 of RF_RED.kml, 15 m) was placed without it.
 */
const ON_GATE_M = 0.1
/** A line this near to the legs all the way is a part of them, a single dash or the whole track. */
const PART_OF_LEGS_M = 50

/** The name of a feature, read like in `findNamedPoints` of shared-route-core. */
function nameOf({ properties }: Feature): string {
  const name: unknown = properties?.name || properties?.Name || properties?.title
  return typeof name === 'string' ? name.trim() : ''
}

/** A line without altitudes, null when it has not even two vertices. */
function lineOf(coordinates: readonly Position[]): Line | null {
  const [first, second, ...others] = coordinates.map(([lng, lat]): LngLat => [lng, lat])
  return first && second ? [first, second, ...others] : null
}

const isGate = (line: Line) => line.length === 3 && distanceM(line) < GATE_MAX_M

/**
 * A drawing as a course for the computation. Every leg declares itself (declaredLegs.ts).
 *
 * From the replaced course it carries over what is not the course itself: points that are no
 * waypoints, areas, and the gate lines of points nobody touched. Other lines are left out, or
 * pieces of the old course would stay on the map; `leftOutLines` says how many. A course
 * drawn from scratch replaces nothing, so `replaced` is null.
 */
export function drawingToGeojson(drawing: SettledDrawing, replaced: ReplacedCourse | null): CourseFromDrawing {
  const names = pointNames(drawing)
  const waypoints = drawing.points.map(({ at }, i): Feature =>
    ({ type: 'Feature', properties: { name: names[i] }, geometry: { type: 'Point', coordinates: [...at] } }))
  const legs = drawing.legs.map((leg, i): Feature => {
    const credit = creditOf(leg)
    return {
      type: 'Feature',
      properties: { [LEG_PROPERTY.order]: i, [LEG_PROPERTY.scenic]: leg.scenic, ...(credit && { [LEG_PROPERTY.source]: credit }) },
      geometry: { type: 'LineString', coordinates: leg.line.map((place) => [...place]) },
    }
  })
  const { features, leftOutLines } = replaced ? carriedOver(drawing, replaced) : { features: [], leftOutLines: 0 }
  return { geojson: { type: 'FeatureCollection', features: [...waypoints, ...legs, ...features] }, leftOutLines }
}

function carriedOver(drawing: SettledDrawing, replaced: ReplacedCourse): { features: Feature[]; leftOutLines: number } {
  const all = featuresOf(replaced.geojson)
  // Whom a gate can belong to, and whether it still holds. A waypoint has to be where it was
  // and on the gate: the computation looks for the crossing of the gate with the track, and
  // would pull any other waypoint to it. Points beside the course cannot be moved here.
  const owners: { at: LngLat; holds: (gate: Line) => boolean }[] = [
    ...replaced.drawing.points.map(({ at }) => {
      const isUntouched = drawing.points.some((point) => samePlace(point.at, at))
      return { at, holds: (gate: Line) => isUntouched && nearestOnLine(gate, at).distanceM <= ON_GATE_M }
    }),
    ...all.flatMap((feature) => {
      const name = nameOf(feature)
      if (feature.geometry?.type !== 'Point' || !name || isCoursePointName(name)) return []
      const [lng, lat] = feature.geometry.coordinates
      return [{ at: [lng, lat] as LngLat, holds: () => true }]
    }),
  ]
  const oldLegs = replaced.drawing.legs.filter(({ state }) => state === 'done').map(({ line }) => line)
  const isOnLegs = (place: LngLat) => oldLegs.some((leg) => nearestOnLine(leg, place).distanceM <= PART_OF_LEGS_M)
  /** Also between its vertices, or a line from one leg straight across to another would count. */
  const isPartOfLegs = (line: Line) => line.every((place, i) => isOnLegs(place)
    && (i === 0 || isOnLegs([(line[i - 1][0] + place[0]) / 2, (line[i - 1][1] + place[1]) / 2])))
  let leftOutLines = 0

  /** Whether a line stays. One that does not is counted, unless the new course has its own instead. */
  const keepsLine = (coordinates: readonly Position[]): boolean => {
    const line = lineOf(coordinates)
    if (!line) return false
    if (isGate(line)) {
      const [nearest] = owners.map((owner) => ({ ...owner, away: distanceM([line[1], owner.at]) })).sort((a, b) => a.away - b.away)
      if (nearest && nearest.away <= GATE_OF_POINT_M) return nearest.holds(line)
    }
    if (!isPartOfLegs(line)) leftOutLines += 1
    return false
  }

  /** What stays of a geometry, null for nothing. A KML can hold several in one placemark. */
  const kept = (geometry: Geometry | null): Geometry | null => {
    if (!geometry) return null
    if (geometry.type === 'LineString') return keepsLine(geometry.coordinates) ? geometry : null
    if (geometry.type === 'MultiLineString') {
      const coordinates = geometry.coordinates.filter(keepsLine)
      return coordinates.length ? { ...geometry, coordinates } : null
    }
    if (geometry.type === 'GeometryCollection') {
      const geometries = geometry.geometries.flatMap((part) => kept(part) ?? [])
      return geometries.length ? { ...geometry, geometries } : null
    }
    return geometry
  }

  const features = all.flatMap((feature): Feature[] => {
    // The old legs and waypoints: the drawing has its own.
    if (isDeclared(feature.properties) || (feature.geometry?.type === 'Point' && isCoursePointName(nameOf(feature)))) return []
    const geometry = kept(feature.geometry)
    return geometry ? [geometry === feature.geometry ? feature : { ...feature, geometry }] : []
  })
  return { features, leftOutLines }
}
