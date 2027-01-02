// The calculation of a course: corridors, gates, the leg of each photo, the answer
// sheet, the split into sets and the letters of photos. Plain data in, plain data out,
// so that it can be used and tested without the map.
//
// Nothing here may need a browser, React or a map library (noBrowser.test.ts). The
// conversion of a KML or GPX document has its own entry, `./parsers`.

export {
  computeRoute,
  type ComputedRoute,
} from './routeImport/computeRoute'
export {
  DISCIPLINE_CONFIGS,
  corridorConfig,
  type DisciplineConfig,
} from './corridors/preciseCorridor'
export { calculateDistance } from './corridors/segments'
// Under its old name: whoever asks about the track of a course must get the declared legs too.
export { courseTrack as buildContinuousTrack, type Declaration } from './corridors/declaredCourse'
export { courseWarningText, type CourseWarning } from './corridors/courseWarnings'
export { buildCourseMatcher, type CourseMatcher, type StoredCourse } from './corridors/courseMatcher'
export {
  isBesideLeg,
  matchedLegIndex,
  matchPointsToCorridors,
  type CorridorMatch,
  type RouteWaypoint,
} from './corridors/matchPoints'
export { matchPointsIncremental } from './corridors/markerMatchCache'
export { isMeasurablePhoto, measurableMarkers } from './corridors/measurableMarkers'
export { creditsOf } from './corridors/courseCredits'
export {
  compareCourses,
  hasCourseChanges,
  type ComparedCourse,
  type CourseChanges,
  type Placed,
  type CourseComparison,
  type DrawnCourse,
  type LegName,
} from './courseChange/compareCourses'
export { renamePatch, type PhotoNameChange, type TitleChange } from './courseChange/namedPoints'
export { besideAxisM, distancesIn, fromPointNames } from './answerSheet/answerSheet'
export { placeOnLeg, type PlaceOnLeg } from './corridors/placeOnLeg'
export { filedWaypointIndex, waypointLabels } from './setSplit/filedWaypoint'
export {
  countTurningPicksToSort,
  listRouteTpOptions,
  orderBySet,
  partitionPicksByRouteTP,
  resolveSetBreakName,
  setBreakDividerIndex,
  type SetKey,
} from './setSplit/partitionPicksBySet'
export { applyPhotoFlag, assignLabel, heldLabel, labelHolders } from './photoLabels/photoLabels'
export {
  APP_FOLDER,
  APP_ROLE,
  findAppWritten,
  withoutAppFeatures,
} from './kmlExport/appFeatures'
export { laaObjectBreaches, type LaaObjectBreach } from './laa/objectBreaches'
export { firstSignOf, isLaaLetter, isLaaSign, LAA_LETTERS, LAA_ONLY, LAA_SYMBOLS, signsOf } from './signs/catalogue'
export {
  DEFAULT_GROUND_MARKER_TYPE,
  GROUND_MARKER_TYPES,
  buildPhotoMarkerKmlName,
  buildPhotoMarkerPrintLabel,
  compareFilenames,
  compareNoGpsPhotos,
  comparePhotoMarkers,
  dropNoGpsPhotosWithMarkers,
  noGpsPhotoDisplayName,
  photoMarkerDisplayName,
  sanitizeGroundMarkers,
  sanitizeNoGpsPhotos,
  sanitizePhotoMarkers,
  type GroundMarker,
  type GroundMarkerType,
  type NoGpsPhoto,
  type PhotoFlag,
  type PhotoMarker,
} from './types/markers'
