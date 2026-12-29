// The part of App.tsx that turns a course file into the arguments of the photo
// matcher, for tests that check it on real course files.

import { existsSync, readdirSync, readFileSync } from 'fs'
import { basename, join } from 'path'
import type { GeoJSON } from 'geojson'
import { parseTextToGeoJSON } from '../../parsers/detect'
import { computeRoute } from '../../routeImport/prepareRoute'
import { DISCIPLINE_CONFIGS, type Discipline } from '../../corridors/preciseCorridor'
import { buildRouteWaypoints } from '../../corridors/buildRouteWaypoints'
import { extractEndName, extractStartName } from '../../corridors/extractStartName'
import { legKey, type CorridorPolygon, type RouteWaypoint } from '../../corridors/matchPoints'
import type { ComputedRoute } from '../../hooks/useCorridorSessionOPFS'

const FIXTURES = join(__dirname, '..', 'fixtures')
const REPO = join(__dirname, '..', '..', '..', '..', '..')

/** Every course file of the repository, one path per file name (some are stored twice). */
export function courseFiles(): string[] {
  const byName = new Map<string, string>()
  for (const dir of [FIXTURES, REPO, join(REPO, 'doc')]) {
    if (!existsSync(dir)) continue
    for (const file of readdirSync(dir)) {
      if (/\.(kml|gpx)$/i.test(file) && !byName.has(file)) byName.set(file, join(dir, file))
    }
  }
  return [...byName.values()]
}

export type Course = {
  route: ComputedRoute
  waypoints: RouteWaypoint[]
  corridors: CorridorPolygon[]
  coveredLegs: Set<string>
}

type Edge = { properties?: { segment?: string } | null; geometry: { coordinates: number[][] } }
const featuresOf = (collection: GeoJSON | null | undefined): Edge[] =>
  ((collection as unknown as { features?: Edge[] } | null)?.features ?? [])

/** Build a course from its parsed file, as the app does after an import. */
export function buildCourse(geojson: GeoJSON, discipline: Discipline = 'rally'): Course {
  const { route } = computeRoute(geojson, DISCIPLINE_CONFIGS[discipline])
  const waypoints = buildRouteWaypoints(route.exactPoints, route.geojson)
  const right = new Map(featuresOf(route.rightSegments).map(f => [f.properties?.segment, f.geometry.coordinates]))
  const corridors = featuresOf(route.leftSegments).map((f): CorridorPolygon => {
    const name = f.properties?.segment ?? ''
    const outline = [...f.geometry.coordinates, ...(right.get(name) ?? []).slice().reverse()]
      .map(([lng, lat]) => [lng, lat] as [number, number])
    const ring = [...outline, outline[0]]
    const lngs = ring.map(c => c[0])
    const lats = ring.map(c => c[1])
    const startName = extractStartName(name)
    return {
      name,
      ring,
      bbox: [Math.min(...lngs), Math.min(...lats), Math.max(...lngs), Math.max(...lats)],
      startName,
      startCoord: waypoints.find(w => w.name === startName)?.coord,
    }
  })
  const coveredLegs = new Set<string>(corridors.map(c => legKey(extractStartName(c.name), extractEndName(c.name))))
  return { route, waypoints, corridors, coveredLegs }
}

/** Read and build one course file. */
export function loadCourse(path: string, discipline: Discipline = 'rally'): Course {
  return buildCourse(parseTextToGeoJSON(readFileSync(path, 'utf-8'), basename(path)), discipline)
}

export const fixture = (name: string): string => join(FIXTURES, name)
