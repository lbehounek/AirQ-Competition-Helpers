// The search for ways along the lines of a map, and the model of a course drawn with it.
//
// Plain data in, plain data out: nothing here needs React, a map library or a browser
// (noBrowser.test.ts). Reading the map data goes through a function the caller passes in.

// The map data.
export { decodeTile, encodeTile, TILE_FORMAT, type TileEdge } from './tile.ts'
export { LAYERS, type Layer } from './classes.ts'
export { Network, type LngLat } from './network.ts'
export {
  CourseDataError, courseDataReader, createTileSource, hasDataAt, tilesAround,
  type CourseDataFailure, type NetworkIndex, type ReadCourseData, type TileSource,
} from './tileSource.ts'

// Airfields, for finding a place on the map by its name or code.
export {
  AIRFIELD_KINDS, findAirfields, parseAirfields, readAirfields, type Airfield, type AirfieldKind, type AirfieldsFile,
} from './airfields.ts'

// Ways for one leg, and which of them to take.
export { routeAlong, straightLeg, type Leg } from './routeAlong.ts'
export { SEARCH_MARGIN_KM, searchMarginKm } from './ends.ts'
export { combine } from './combine.ts'
export { distanceM } from './distance.ts'
export { legOptions, measureLeg, offeredWays, SEARCHED, wayAlong, type LegOption } from './legOptions.ts'
export { NEAR_M, nearLines, ON_LINE_M, type NearLine } from './nearLines.ts'
export { suggest } from './suggest.ts'

// Warnings about a course.
export { breaches, FAI_RULES, METRES_PER_NM, ownRulesFrom, turnBetween, type Breach, type CourseRules, type FaiDiscipline } from './courseRules.ts'
export { laaCourseBreaches, type LaaCourseBreach } from './laa/courseBreaches.ts'
export { exemptRadiusM, flownTwice, type FlownTwice, type TwiceLeg } from './laa/flownTwice.ts'
export { asMeasured, LAA, LAA_B } from './laa/limits.ts'
export { areasOnTheWay, isInside, leaves, type Airspace, type AirspaceFile, type AirspaceKind } from './airspace.ts'

// The drawn course: what is stored, and every edit of it.
export {
  EMPTY_DRAWING,
  type Along, type ChosenRules, type CourseDrawing, type DoneLeg, type DrawnLeg, type DrawnPoint, type Followed, type Line,
  type OpenLeg, type SettledDrawing,
} from './course/types.ts'
export {
  appendPoint, chooseWay, FOLLOWED_LEGS_START_SCENIC, insertPoint, isKept, keepAllStraight, keepStraight, movePoint, newPointId,
  removePoint, setScenic, startsScenic, suggestWay, type OfferedWay,
} from './course/edit.ts'
export { nearestOnLine } from './course/line.ts'
export { isCoursePointName, nameMap, pointNames, type NameMap } from './course/names.ts'
export { answerSearch, openSearches, retrySearches, type LegSearch, type SearchAnswer } from './course/searches.ts'
export { applyProblems, isSameCourse, laaBreachesOf, limitsOf, MIN_POINTS, settled, type ApplyProblem } from './course/ready.ts'
export { creditOf, OSM_CREDIT } from './course/credits.ts'

// Between a drawing and the course the application computes from.
export { courseChecksum } from './course/checksum.ts'
export { declaredCourse, declaredLegs, LEG_PROPERTY, type DeclaredLeg } from './course/declaredLegs.ts'
export { drawingFromCourse, isReadFromCourse, type ComputedCourse } from './course/fromCourse.ts'
export { drawingToGeojson, type CourseFromDrawing, type ReplacedCourse } from './course/toGeojson.ts'
