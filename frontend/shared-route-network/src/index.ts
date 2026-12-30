// The search for ways along the lines of a map, and warnings about a course.
//
// Plain data in, plain data out: nothing here needs React, a map library or a browser. Reading the map data goes through a function the caller passes in.

// The map data.
export { decodeTile, encodeTile, type TileEdge } from './tile.ts'
export { LAYERS, type Layer } from './classes.ts'
export { Network, type LngLat } from './network.ts'
export {
  CourseDataError, courseDataReader, createTileSource, hasDataAt, tilesAround,
  type CourseDataFailure, type NetworkIndex, type ReadCourseData, type TileSource,
} from './tileSource.ts'

// Ways for one leg, and which of them to take.
export { routeAlong, straightLeg, type Leg } from './routeAlong.ts'
export { combine } from './combine.ts'
export { distanceM, legOptions, measureLeg, wayAlong, type LegOption } from './legOptions.ts'
export { suggest } from './suggest.ts'

// Warnings about a course.
export { breaches, FAI_RULES, METRES_PER_NM, turnBetween, type Breach, type CourseRules } from './courseRules.ts'
export { areasOnTheWay, isInside, type Airspace, type AirspaceFile, type AirspaceKind } from './airspace.ts'
