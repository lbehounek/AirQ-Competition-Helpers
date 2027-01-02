import { inUnit, toMetres, traitsOf, type Discipline, type LengthUnit } from '@airq/shared-discipline'
import { unitOfWarning, type CourseWarning } from './courseWarnings'
import type { Feature, FeatureCollection, GeoJSON, LineString, Point, Position } from 'geojson'
// Individual @turf subpackages rather than the `@turf/turf` barrel:
// same modules, no phantom dependency.
import { lineString, point } from '@turf/helpers'
import { length as turfLength } from '@turf/length'
import { getCoord } from '@turf/invariant'
import { bearing as turfBearing } from '@turf/bearing'
import { destination } from '@turf/destination'
import type { LonLatAlt, Segment } from './segments'
import { crossingsOf, nearestOnTrack } from './trackLookup'
import { calculateDistance, buildContinuousTrackWithSources, isTpGatePerpendicular } from './segments'

const DEBUG = (import.meta as any)?.env?.VITE_DEBUG_CORRIDORS === 'true' || (import.meta as any)?.env?.VITE_DEBUG_CORRIDORS === '1'
/** Prints only when VITE_DEBUG_CORRIDORS is on. */
const log = (...args: any[]) => { if (DEBUG) console.log(...args) }

export type CorridorOutput = {
  left: Feature<LineString>
  right: Feature<LineString>
}

/** Where photos may be: how far after a point of the course, and how far beside the track. */
export type DisciplineConfig = {
  /** The unit the two distances below are in, and the one distances are printed in. */
  unit: LengthUnit
  /** From the start, in `unit`; 0 when photos may lie right behind it. */
  spAfter: number
  /** From every turning point, in `unit`. */
  tpAfter: number
  leftDistanceM: number
  rightDistanceM: number
  /** People also name photos by the words of the LAA rules, see `photoNameAsStored`. Missing = no. */
  laaWords?: true
}

export const DISCIPLINE_CONFIGS: Record<Discipline, DisciplineConfig> = {
  precision: { unit: 'NM', spAfter: 0.5, tpAfter: 0.5, leftDistanceM: 100, rightDistanceM: 0 },
  rally:     { unit: 'NM', spAfter: 5.0, tpAfter: 1.0, leftDistanceM: 300, rightDistanceM: 300 },
  // LAA art. 2.8.7(a), (b): at most 200 m from the axis, nothing within 2 km after a turning
  // point. The start is none: a photo may lie right behind it (the owner, 2027-01-02). The same
  // in every class.
  ul:        { unit: 'km', spAfter: 0, tpAfter: 2, leftDistanceM: 200, rightDistanceM: 200, laaWords: true },
}

/**
 * The rules a competition is flown by: those of its discipline, with the rally
 * option to let photos start 1 NM after SP instead of 5 NM. The other disciplines
 * ignore the option.
 */
export function corridorConfig(discipline: Discipline, use1NmAfterSp: boolean): DisciplineConfig {
  const base = DISCIPLINE_CONFIGS[discipline]
  return traitsOf(discipline).nearStartOption && use1NmAfterSp ? { ...base, spAfter: 1.0 } : base
}

// How far from a waypoint label we will look for its gate perpendicular.
const MAX_GATE_SEARCH_M = 2000
// A gate crossing further than this from the label is not this waypoint's.
const MAX_EXACT_SNAP_M = 500
// A gate is placed this far short of the next waypoint at the latest, so a
// short leg still leaves a corridor between the gate and the turn.
export const GATE_MARGIN_M = 200

/** Bearing from a to b in degrees, -180 to 180. */
function calculateBearing(a: LonLatAlt, b: LonLatAlt): number {
  return turfBearing(point([a[0], a[1]]), point([b[0], b[1]]))
}

/** The point `distanceMeters` from the origin in the given bearing; keeps the altitude. */
function projectCoordinate(origin: LonLatAlt, bearingDeg: number, distanceMeters: number): LonLatAlt {
  const dest = destination(point([origin[0], origin[1]]), distanceMeters / 1000, bearingDeg, { units: 'kilometers' })
  const [lon, lat] = getCoord(dest)
  return [lon, lat, origin[2]]
}

// moved: isDashedConnectorLine/extract/buildContinuousTrack* to segments.ts

/** The two sides of a corridor along the track; null for a track of one vertex. */
export function generateLeftRightCorridor(track: LonLatAlt[], leftDistanceM = 300, rightDistanceM = 300): CorridorOutput | null {
  if (track.length < 2) return null

  // Simple segment-by-segment approach: no averaging, no complex bearing calculations
  // Each segment gets processed independently with start→end bearing
  const left: LonLatAlt[] = []
  const right: LonLatAlt[] = []
  const bearings: number[] = []
  const segLengths: number[] = []

  // Process each segment independently
  for (let i = 0; i < track.length - 1; i++) {
    const segmentStart = track[i]
    const segmentEnd = track[i + 1]

    // Calculate single bearing for this entire segment
    const segmentBearing = calculateBearing(segmentStart, segmentEnd)
    bearings.push(segmentBearing)
    // compute length for last-leg heuristics
    const segLenM = turfLength(lineString([[segmentStart[0], segmentStart[1]], [segmentEnd[0], segmentEnd[1]]]), { units: 'kilometers' }) * 1000
    segLengths.push(segLenM)
    const leftBearing = (segmentBearing - 90 + 360) % 360
    const rightBearing = (segmentBearing + 90) % 360

    // Offset start point of segment
    if (i === 0) {
      left.push(projectCoordinate(segmentStart, leftBearing, leftDistanceM))
      right.push(rightDistanceM > 0 ? projectCoordinate(segmentStart, rightBearing, rightDistanceM) : [...segmentStart] as LonLatAlt)
    }

    // Offset end point of segment (always add, creates clean segment boundaries)
    // For the very last segment, consider freezing bearing if last leg is tiny or sharply turns
    if (i === track.length - 2 && bearings.length >= 2) {
      const lastLen = segLengths[segLengths.length - 1]
      const prevBearing = bearings[bearings.length - 2]
      const angleDiff = Math.abs(((segmentBearing - prevBearing + 540) % 360) - 180)
      const isTiny = lastLen < 40 // meters threshold
      const isSharp = angleDiff > 50 // degrees threshold
      const finalBearing = (isTiny || isSharp) ? prevBearing : segmentBearing
      const finalLeftBearing = (finalBearing - 90 + 360) % 360
      const finalRightBearing = (finalBearing + 90) % 360
      left.push(projectCoordinate(segmentEnd, finalLeftBearing, leftDistanceM))
      right.push(rightDistanceM > 0 ? projectCoordinate(segmentEnd, finalRightBearing, rightDistanceM) : [...segmentEnd] as LonLatAlt)
    } else {
      left.push(projectCoordinate(segmentEnd, leftBearing, leftDistanceM))
      right.push(rightDistanceM > 0 ? projectCoordinate(segmentEnd, rightBearing, rightDistanceM) : [...segmentEnd] as LonLatAlt)
    }
  }
  
  return {
    left: lineString(left as Position[], { role: 'left', color: 'green' }),
    right: lineString(right as Position[], { role: 'right', color: 'green' }),
  }
}

/** `TP`/`CP` prefix, optional space/hyphen/underscore, then the number. */
const TP_NAME_PATTERN = /^(TP|CP)[\s\-_]?\d+\b/i

/**
 * The first run of digits in a waypoint name, used to order turning points.
 * Stripping every non-digit instead — the old behaviour — turned `CP 1 A` into
 * 11, which sorted it after `TP 10`.
 */
export function turningPointNumber(name: string): number {
  const m = name.match(/\d+/)
  return m ? parseInt(m[0], 10) : 0
}

/**
 * SP, FP and the turning points of a file by their names, the turning points in the
 * order of their numbers. Named points that are none of these are in `unrecognised`.
 */
export function findNamedPoints(input: GeoJSON): { sp?: LonLatAlt, tps: Array<{ name: string, coord: LonLatAlt }>, fp?: LonLatAlt, unrecognised: string[] } {
  const out: { sp?: LonLatAlt, tps: Array<{ name: string, coord: LonLatAlt }>, fp?: LonLatAlt, unrecognised: string[] } = { tps: [], unrecognised: [] }
  function scan(g: any) {
    if (!g) return
    if (g.type === 'FeatureCollection') {
      for (const f of (g as FeatureCollection).features) scan(f)
    } else if (g.type === 'Feature') {
      const f = g as Feature
      const geom = f.geometry
      const nameRaw = (f.properties?.name || f.properties?.Name || f.properties?.title) as string | undefined
      const name = nameRaw?.trim()
      if (geom?.type === 'Point' && name) {
        const p = geom as Point
        const c = p.coordinates as LonLatAlt
        if (name === 'SP') out.sp = c
        else if (name === 'FP') out.fp = c
        // Rally/Precision source KMLs name turning points as `TP n` or
        // `CP n` (Control Point) depending on the authoring tool.
        // Accept either prefix, optional space, one or more digits
        // (e.g. `TP1`, `TP 1`, `TP10`, `CP 15`) — feedback 2026-04-23.
        // Separator is optional and may be a space, hyphen or underscore:
        // `TP1`, `TP 1`, `TP-3`, `CP_15` all occur in the wild. Still anchored
        // on the prefix so a settlement named "Tperice" cannot match.
        else if (TP_NAME_PATTERN.test(name)) out.tps.push({ name, coord: c })
        // Anything else that is named but unmatched gets reported rather than
        // silently ignored. A placemark the author meant as a turning point but
        // typed as `OT 4` used to vanish, taking its corridor leg with it.
        // `SC n` scenic points are a deliberate, known exclusion.
        else if (!/^SC\s?\d*/i.test(name)) out.unrecognised.push(name)
      }
    }
  }
  scan(input)
  // sort TPs by number if present
  out.tps.sort((a, b) => turningPointNumber(a.name) - turningPointNumber(b.name))
  return out
}

// Removed redundant dashed-pair heuristics; rely on continuity and main-track-only build

/** The index of the track vertex nearest to the target. */
export function nearestTrackIndex(track: LonLatAlt[], target: LonLatAlt): number {
  // Approximate: the vertex minimising planar distance. A degree of longitude
  // is only cos(latitude) as long as a degree of latitude — 0.64 at 50°N — so
  // comparing raw degrees stretches the east-west axis and can prefer a vertex
  // that is further away on the ground. Measured over 1680 waypoint
  // resolutions the raw and corrected metrics disagreed 19 times; correctness,
  // not a fix for any reported symptom.
  const cosLat = Math.cos(target[1] * Math.PI / 180)
  let bestIdx = 0
  let bestDist = Infinity
  for (let i = 0; i < track.length; i++) {
    const dx = (track[i][0] - target[0]) * cosLat
    const dy = track[i][1] - target[1]
    const d = dx * dx + dy * dy
    if (d < bestDist) { bestDist = d; bestIdx = i }
  }
  return bestIdx
}

/** The place a distance after a track vertex, or the end of the track when it is shorter. */
export function pointAtDistanceAlongTrack(track: LonLatAlt[], startIdx: number, distanceMeters: number): { point: LonLatAlt, bearing: number, segmentIndex: number } | null {
  // A one-vertex track has no segment to walk, and the tail return below would
  // read track[-1]. The `| null` in the signature existed for this case but was
  // never actually produced, so callers' guards were dead code.
  if (track.length < 2) return null
  // walk segments from startIdx and interpolate
  let remaining = distanceMeters
  for (let i = startIdx; i < track.length - 1; i++) {
    const a = track[i]
    const b = track[i + 1]
    // use turf distance
    const segLenM = turfLength(lineString([ [a[0], a[1]], [b[0], b[1]] ]), { units: 'kilometers' }) * 1000
    if (remaining <= segLenM) {
      const brg = calculateBearing(a, b)
      const p = projectCoordinate(a, brg, remaining)
      return { point: p, bearing: brg, segmentIndex: i }
    }
    remaining -= segLenM
  }
  const lastBrg = calculateBearing(track[track.length - 2], track[track.length - 1])
  return { point: track[track.length - 1], bearing: lastBrg, segmentIndex: track.length - 2 }
}

/** The line across the track at a point; with no right distance it ends at the track. */
export function buildGateAtPoint(center: LonLatAlt, localBearingDeg: number, leftDistanceM: number, rightDistanceM: number): Feature<LineString> {
  const leftBearing = (localBearingDeg - 90 + 360) % 360
  const left = projectCoordinate(center, leftBearing, leftDistanceM)
  const right = rightDistanceM > 0
    ? projectCoordinate(center, (localBearingDeg + 90) % 360, rightDistanceM)
    : [...center] as LonLatAlt
  return lineString([left as Position, right as Position], { role: 'gate', color: 'red' })
}

/** Along-track distance in metres between two track vertex indices. */
function trackDistanceBetween(track: LonLatAlt[], fromIdx: number, toIdx: number): number {
  const lo = Math.min(fromIdx, toIdx)
  const hi = Math.min(Math.max(fromIdx, toIdx), track.length - 1)
  let total = 0
  for (let i = lo; i < hi; i++) total += calculateDistance(track[i], track[i + 1])
  return total
}

/**
 * The gate sits a fixed distance after a waypoint — 5 NM after SP, 1 NM after
 * each TP — with nothing stopping it from landing *past* the next waypoint.
 * When it does, start and end snap to the same segment and the corridor becomes
 * a two-point stub running backwards; when two consecutive legs together are
 * shorter than the offset, the slice comes out empty and BOTH legs vanish.
 * Clamp the walk to this leg, and report null when the leg cannot hold a gate
 * at all so the caller can say so instead of drawing nonsense.
 */
export function clampedGateOffset(track: LonLatAlt[], fromIdx: number, toIdx: number, desiredM: number): { offsetM: number, clamped: boolean, legM: number } | null {
  const legM = trackDistanceBetween(track, fromIdx, toIdx)
  const usable = legM - GATE_MARGIN_M
  if (usable <= 0) return null
  // `clamped` matters to the reader, not just to us: a clamped gate is NOT at
  // the rule-defined 5 NM / 1 NM, yet the gate feature and the corridor label
  // both still say it is. Moving it silently is the same class of defect this
  // whole change exists to remove.
  return { offsetM: Math.min(desiredM, usable), clamped: usable < desiredM, legM }
}

/** One phrasing for the clamp notice, used by all three gate call sites. */
export function clampWarning(fromName: string, toName: string, offset: number, unit: LengthUnit, g: { offsetM: number, legM: number }): CourseWarning {
  return { key: 'gateMoved', from: fromName, to: toName, gate: offset, leg: inUnit(g.legM, unit).toFixed(2), moved: inUnit(g.offsetM, unit).toFixed(2), ...unitOfWarning(unit) }
}

/**
 * Does any track vertex in this span come from a segment that was spliced back
 * together from a dash run? One dashed piece anywhere in the leg is enough —
 * the leg was authored dashed and gets no corridor.
 */
function spanTouchesDashed(fromIdx: number, toIdx: number, sourceSegIdx: number[], dashed: ReadonlySet<number>): boolean {
  if (dashed.size === 0) return false
  const lo = Math.max(0, Math.min(fromIdx, toIdx))
  const hi = Math.min(Math.max(fromIdx, toIdx), sourceSegIdx.length - 1)
  // Check exactly the vertices `buildPreciseSlice` will put into this corridor:
  // the span's INTERIOR vertices, lo+1 … hi. Its loop runs
  // `start.segmentIndex + 1 … end.segmentIndex`, so this mirrors it exactly.
  //
  // The terminal edge is deliberately NOT checked. The end waypoint snaps part
  // way along the edge it shares with the next leg, so on MZB that edge already
  // belongs to the following dashed segment while the leg itself is solid —
  // testing it would wrongly suppress SP→TP 1. Scanning from `lo` rather than
  // `lo + 1` is the mirror-image error: it suppressed the solid TP 3→TP 4 and
  // TP 6→TP 7. Both were caught by running the real fixtures, not by reasoning.
  if (lo === hi) {
    // A single-edge span has no interior vertex, so the loop below would see
    // nothing and the leg would silently keep its corridor while the banner
    // claimed otherwise. Judge that one edge directly — it carries the later
    // vertex's index. Reachable when a dash run is the LAST segment of the
    // track, leaving no following edge to push `toSeg` past the run.
    return dashed.has(sourceSegIdx[Math.min(lo + 1, sourceSegIdx.length - 1)])
  }
  for (let i = lo + 1; i <= hi; i++) if (dashed.has(sourceSegIdx[i])) return true
  return false
}

/** Whether the track between two segments is drawn all the way, with no bridged gap. */
function isSpanOnMain(fromIdx: number, toIdx: number, sourceSegIdx: number[], gapAfterIndex: boolean[], mainSegmentIndexSet: Set<number>): boolean {
  if (fromIdx > toIdx) return false
  if (fromIdx === toIdx) {
    // A single-segment span can still BE the synthetic chord the track builder
    // welds across a gap, so it must face the same gap test as the loop below.
    // Without this the MZB 2026 rally drew a corridor straight along an 11.6 km
    // chord from TP 4 to TP 6: both the gate and the next turning point landed
    // on that one chord segment, fromIdx === toIdx, and the gap was never
    // consulted. The result bypassed a real turn and looked plausible.
    if (gapAfterIndex[fromIdx]) return false
    const segIdx = sourceSegIdx[fromIdx]
    return mainSegmentIndexSet.has(segIdx)
  }
  for (let i = fromIdx; i < toIdx; i++) {
    if (gapAfterIndex[i]) return false
    const a = sourceSegIdx[i]
    const b = sourceSegIdx[i + 1]
    if (!mainSegmentIndexSet.has(a) || !mainSegmentIndexSet.has(b)) return false
  }
  return true
}

/** The gate a distance after a vertex; null when the track to it is not drawn all the way. */
function maybeBuildGateFromStartIdxDistance(
  track: LonLatAlt[],
  startIdx: number,
  distanceMeters: number,
  leftDistanceM: number,
  rightDistanceM: number,
  sourceSegIdx: number[],
  gapAfterIndex: boolean[],
  mainSegmentIndexSet: Set<number>
): Feature<LineString> | null {
  const along = pointAtDistanceAlongTrack(track, startIdx, distanceMeters)
  if (!along) return null
  const fromIdx = Math.min(startIdx, along.segmentIndex)
  const toIdx = Math.max(startIdx, along.segmentIndex)
  if (!isSpanOnMain(fromIdx, toIdx, sourceSegIdx, gapAfterIndex, mainSegmentIndexSet)) return null
  return buildGateAtPoint(along.point, along.bearing, leftDistanceM, rightDistanceM)
}

type WaypointData = {
  sp?: LonLatAlt
  tps: Array<{ name: string, coord: LonLatAlt }>
  fp?: LonLatAlt
}

/** Closer than this to the next vertex, a place counts as the vertex: the piece between them has no usable direction. */
const SAME_PLACE_M = 1

/**
 * Where a corridor begins that has no distance to keep from its point: in the point itself.
 *
 * Every other corridor is measured from the vertex nearest to its point, which is off by up to
 * half of a piece and nobody notices behind several kilometres. Here it would let the corridor
 * begin before the start, or leave out its first kilometres.
 */
function startInPoint(track: LonLatAlt[], target: LonLatAlt): { point: LonLatAlt, segmentIndex: number, bearing: number } {
  const at = snapPointToTrack(track, target)
  const next = at.segmentIndex + 1
  if (next >= track.length - 1 || calculateDistance(at.point, track[next]) > SAME_PLACE_M) return at
  return { point: track[next], segmentIndex: next, bearing: calculateBearing(track[next], track[next + 1]) }
}

/** The nearest place on the track, its segment and the bearing of that segment. */
function snapPointToTrack(track: LonLatAlt[], target: LonLatAlt): { point: LonLatAlt, segmentIndex: number, bearing: number } {
  if (track.length < 2) return { point: track[0], segmentIndex: 0, bearing: 0 }
  
  const { coord: [lon, lat], index } = nearestOnTrack(track, target)
  const segIndex = Math.max(0, Math.min(index, track.length - 2))

  // FIXED: Use the bearing of the actual segment the point lies on
  const brg = calculateBearing(track[segIndex], track[segIndex + 1])
  return { point: [lon, lat, target[2] || 0], segmentIndex: segIndex, bearing: brg }
}

/** The track between two places on it, ends included; empty when they are in the wrong order. */
export function buildPreciseSlice(track: LonLatAlt[], start: { point: LonLatAlt, segmentIndex: number }, end: { point: LonLatAlt, segmentIndex: number }): LonLatAlt[] {
  if (start.segmentIndex > end.segmentIndex) return []
  if (start.segmentIndex === end.segmentIndex) return [start.point, end.point]
  const out: LonLatAlt[] = []
  out.push(start.point)
  // include intermediate vertices strictly between segments
  for (let i = start.segmentIndex + 1; i <= end.segmentIndex; i++) {
    out.push(track[i])
  }
  out.push(end.point)
  return out
}

/**
 * The name a corridor is stored under, "1NM-after-TP 1→TP 2" or "2km-after-TP 1→TP 2". The
 * legs of the answer sheet are read from it (extractStartName.ts), so there is one template
 * for guessed and declared legs. Only the points are read, never the distance or its unit.
 */
export const corridorName = (offset: number, unit: LengthUnit, from: string, to: string): string => `${offset}${unit}-after-${from}→${to}`

/**
 * Non-consecutive turning-point numbers mean a waypoint was lost upstream — an
 * unreadable name, a missing gate, geometry filtered away. The corridor that spans the
 * hole looks entirely normal on the map, so say it out loud.
 */
export function skippedPointWarnings(tps: ReadonlyArray<{ name: string }>): CourseWarning[] {
  return tps.slice(1).flatMap(({ name }, i): CourseWarning[] =>
    turningPointNumber(name) === turningPointNumber(tps[i].name) + 1 ? [] : [{ key: 'skippedPoint', from: tps[i].name, to: name }])
}

/**
 * Named points of a file that are not part of the course. A placemark the author meant as
 * a turning point but named unusually used to disappear without trace, and its corridor
 * leg with it.
 */
export const unrecognisedWarnings = (names: readonly string[]): CourseWarning[] =>
  names.length ? [{ key: 'unrecognised', count: names.length, names: names.map(n => `"${n}"`).join(', ') }] : []

/**
 * One corridor per leg, from its gate to the next waypoint. A leg that gets none is
 * reported in `warnings`, never dropped silently.
 */
export function generateSegmentedCorridors(
  track: LonLatAlt[],
  waypoints: WaypointData,
  leftDistanceM: number,
  rightDistanceM: number,
  _originalInput: GeoJSON,
  sourceSegIdx: number[],
  gapAfterIndex: boolean[],
  mainSegmentIndexSet: Set<number>,
  _segments: Segment[],
  dashedSegmentIndices: ReadonlySet<number>,
  { spAfter, tpAfter, unit }: Pick<DisciplineConfig, 'spAfter' | 'tpAfter' | 'unit'> = DISCIPLINE_CONFIGS.rally
): { leftSegments: Feature<LineString>[], rightSegments: Feature<LineString>[], endGates: Feature<LineString>[], warnings: CourseWarning[] } {
  log('\n=== GENERATING SEGMENTED CORRIDORS ===')
  
  const leftSegments: Feature<LineString>[] = []
  const rightSegments: Feature<LineString>[] = []
  const endGates: Feature<LineString>[] = []
  // Every abandoned leg appends here. Dropping a corridor silently is what
  // let a whole competition ship on a map with five wrong legs.
  const warnings: CourseWarning[] = []
  
  // Step 1: Validate we have required waypoints
  if (!waypoints.sp || waypoints.tps.length === 0) {
    warnings.push({ key: 'noPoints' })
    return { leftSegments, rightSegments, endGates, warnings }
  }
  
  log(`✅ Found: SP + ${waypoints.tps.length} TPs + ${waypoints.fp ? 'FP' : 'no FP'}`)
  
  // Step 2: walk the route as consecutive waypoint pairs. A leg is defined
  // purely by adjacency in this list, which is why a single dropped or
  // mis-ordered entry used to draw a corridor straight past a real turn.
  const route: Array<{ name: string, coord: LonLatAlt }> = [
    { name: 'SP', coord: waypoints.sp },
    ...waypoints.tps,
  ]
  if (waypoints.fp) route.push({ name: 'FP', coord: waypoints.fp })

  warnings.push(...skippedPointWarnings(waypoints.tps))

  // Step 3: one corridor per leg, running from this leg's gate to the next
  // waypoint. Every abandoned leg appends a warning; none may exit quietly.
  for (let i = 0; i < route.length - 1; i++) {
    const from = route[i]
    const to = route[i + 1]
    const offset = i === 0 ? spAfter : tpAfter
    // Use the waypoint's own name. The SP leg used to hardcode `TP1` while
    // every other leg used the KML's name, so on a course naming its points
    // `TP 1` the SP leg's key never matched the route and that leg was treated
    // as uncovered for the whole rest of the pipeline.
    const segmentName = corridorName(offset, unit, from.name, to.name)

    const fromIdx = nearestTrackIndex(track, from.coord)
    const toIdx = nearestTrackIndex(track, to.coord)

    // No distance to keep: nothing can be too short for it, nor moved.
    const gateOffset = offset === 0 ? 'inPoint' : clampedGateOffset(track, fromIdx, toIdx, toMetres(offset, unit))
    if (gateOffset === null) {
      warnings.push({ key: 'legTooShort', from: from.name, to: to.name, gate: offset, ...unitOfWarning(unit) })
      continue
    }
    if (gateOffset !== 'inPoint' && gateOffset.clamped) warnings.push(clampWarning(from.name, to.name, offset, unit, gateOffset))
    const gateAlong = gateOffset === 'inPoint' ? startInPoint(track, from.coord) : pointAtDistanceAlongTrack(track, fromIdx, gateOffset.offsetM)
    if (!gateAlong) {
      warnings.push({ key: 'noTrack', from: from.name, to: to.name })
      continue
    }
    // Use the exact gate position and bearing; re-snapping loses both.
    const start = { point: gateAlong.point, segmentIndex: gateAlong.segmentIndex }
    const end = snapPointToTrack(track, to.coord)

    const fromSeg = Math.min(start.segmentIndex, end.segmentIndex)
    const toSeg = Math.max(start.segmentIndex, end.segmentIndex)
    if (!isSpanOnMain(fromSeg, toSeg, sourceSegIdx, gapAfterIndex, mainSegmentIndexSet)) {
      warnings.push({ key: 'interrupted', from: from.name, to: to.name })
      continue
    }

    // A leg the author drew as a DASHED line is a scenic leg: the geometry is
    // reconstructed so this waypoint snaps correctly and the course measures its
    // true length, but no corridor is drawn along it. That is the rule the whole
    // uncovered-leg mechanism in matchPoints/extractStartName is built around —
    // a photo in a scenic leg attributes to the leg precisely BECAUSE the leg
    // has no corridor polygon.
    if (spanTouchesDashed(fromSeg, toSeg, sourceSegIdx, dashedSegmentIndices)) {
      warnings.push({ key: 'dashed', from: from.name, to: to.name })
      continue
    }

    const preciseSlice = buildPreciseSlice(track, start, { point: end.point, segmentIndex: end.segmentIndex })
    if (preciseSlice.length < 2) {
      warnings.push({ key: 'gateBeyond', from: from.name, to: to.name })
      continue
    }

    const lr = generateLeftRightCorridor(preciseSlice, leftDistanceM, rightDistanceM)
    if (!lr) {
      warnings.push({ key: 'notBuilt', from: from.name, to: to.name })
      continue
    }
    leftSegments.push(lineString(lr.left.geometry.coordinates as Position[], { segment: segmentName }))
    rightSegments.push(lineString(lr.right.geometry.coordinates as Position[], { segment: segmentName }))
    log(`🟢 Corridor ${i + 1}: ${segmentName} (${start.segmentIndex}→${end.segmentIndex})`)
  }

  log(`\n🎯 RESULT: Generated ${leftSegments.length} corridor segments with gaps in forbidden zones`)
  
  return { leftSegments, rightSegments, endGates, warnings }
}

/** Every gate line of a file with its middle vertex. */
function extractGateCenterCandidates(input: GeoJSON): Array<{ center: LonLatAlt, line: LonLatAlt[] } > {
  const out: Array<{ center: LonLatAlt, line: LonLatAlt[] }> = []
  const consider = (coords: LonLatAlt[]) => {
    if (!coords || !isTpGatePerpendicular(coords)) return
    out.push({ center: coords[1], line: coords })
  }
  function scan(g: any) {
    if (!g) return
    if (g.type === 'FeatureCollection') {
      for (const f of (g as FeatureCollection).features) scan(f)
    } else if (g.type === 'Feature') {
      const f = g as Feature
      const geom = f.geometry
      scan(geom)
    } else if (g.type === 'GeometryCollection') {
      // extractAllSegments learned to read a KML <MultiGeometry>; without the
      // same here, such a file yields a track but no gates at all.
      for (const geom of (g.geometries ?? [])) scan(geom)
    } else if (g.type === 'MultiLineString') {
      for (const line of (g.coordinates ?? [])) consider(line as LonLatAlt[])
    } else if (g.type === 'LineString') {
      consider((g as LineString).coordinates as LonLatAlt[])
    }
  }
  scan(input)
  return out
}

/**
 * The waypoints moved from their labels to the track: to the crossing with their own gate
 * line, otherwise to the nearest place, which is reported in `warnings`.
 */
function computeExactWaypoints(input: GeoJSON, track: LonLatAlt[], warnings: CourseWarning[]): { sp?: LonLatAlt, tps: Array<{ name: string, coord: LonLatAlt }>, fp?: LonLatAlt, exactPointFeatures: Feature<Point>[] } {
  const named = findNamedPoints(input)
  const candidates = extractGateCenterCandidates(input)
  const exactPointFeatures: Feature<Point>[] = []
  const result: { sp?: LonLatAlt, tps: Array<{ name: string, coord: LonLatAlt }>, fp?: LonLatAlt } = { tps: [] }

  // A file without a usable line cannot be built. Said here and not by the first
  // question about the empty track.
  if (track.length < 2) throw new Error('The course has no track')

  function attachExact(name: string, approx: LonLatAlt): LonLatAlt | undefined {
    // Find the candidate gate nearest this label that also crosses the track.
    // Proximity is filtered first so a scenic point's gate cannot be stolen.
    let bestD = Infinity
    let crossings: [number, number][] = []
    for (const { center, line } of candidates) {
      // Measured on the ground, not in raw squared degrees. `d2 <= 0.0004`
      // described itself as "~2 km" but is really an ellipse 2.23 km
      // north-south by 1.43 km east-west at 50°N, so it could disqualify a
      // turning point's own gate purely for lying east of it.
      const d = calculateDistance(center, approx)
      if (d > MAX_GATE_SEARCH_M || d >= bestD) continue
      const found = crossingsOf(track, line)
      if (found.length === 0) continue
      bestD = d
      crossings = found
    }
    if (crossings.length > 0) {
      // A gate perpendicular reaches ~926 m each side, so wherever the course
      // passes within that of itself the gate crosses the track TWICE. The
      // old code took features[0] — turf's sweepline order, which has nothing
      // to do with which crossing belongs to this turning point, and picked
      // the wrong one by 109 m vs 71 m in the reproduced case. Take the
      // crossing nearest the label instead.
      let best: [number, number] | null = null
      let bestDist = Infinity
      for (const c of crossings) {
        const dist = calculateDistance(c, approx)
        if (dist < bestDist) { bestDist = dist; best = c }
      }
      if (best && bestDist <= MAX_EXACT_SNAP_M) {
        const [lon, lat] = best
        const exact: LonLatAlt = [lon, lat, approx[2] || 0]
        exactPointFeatures.push(point([lon, lat], { name, role: 'exact' }) as Feature<Point>)
        return exact
      }
      // Every crossing of this gate is implausibly far from the label. Fall
      // through to the plain snap rather than trust it — but say so: this is
      // precisely the case where the label is least trustworthy, and the
      // result moves the gate, the corridor start and the answer-sheet
      // distances that hang off this waypoint.
      warnings.push({ key: 'gateFarFromLabel', name, distance: Math.round(bestDist), limit: MAX_EXACT_SNAP_M })
    }
    // Fallback: snap the label to the track as the exact point.
    if (crossings.length === 0) {
      warnings.push({ key: 'noGateLine', name, limit: MAX_GATE_SEARCH_M })
    }
    const { coord: [lon, lat] } = nearestOnTrack(track, approx)
    const exact: LonLatAlt = [lon, lat, approx[2] || 0]
    exactPointFeatures.push(point([lon, lat], { name, role: 'exact' }) as Feature<Point>)
    return exact
  }

  if (named.sp) {
    const exact = attachExact('SP', named.sp)
    if (exact) result.sp = exact
  }
  for (const tp of named.tps) {
    const exact = attachExact(tp.name, tp.coord)
    if (exact) result.tps.push({ name: tp.name, coord: exact })
  }
  if (named.fp) {
    const exact = attachExact('FP', named.fp)
    if (exact) result.fp = exact
  }

  // keep TP order
  result.tps.sort((a, b) => turningPointNumber(a.name) - turningPointNumber(b.name))

  return { ...result, exactPointFeatures }
}

/**
 * Everything drawn for a course: gates, corridors, waypoints on the track, and the
 * warnings about what is missing. Throws when the file has no usable line.
 */
export function buildPreciseCorridorsAndGates(input: GeoJSON, config: DisciplineConfig = DISCIPLINE_CONFIGS.rally): { gates: Feature<LineString>[], points: Feature<Point>[], exactPoints: Feature<Point>[], leftSegments: Feature<LineString>[], rightSegments: Feature<LineString>[], warnings: CourseWarning[] } {
  const { spAfter, tpAfter, unit, leftDistanceM, rightDistanceM } = config
  const { track, sourceSegIdx, gapAfterIndex, segments, mainSegmentIndexSet, dashedSegmentIndices, diagnostics } = buildContinuousTrackWithSources(input)
  const warnings: CourseWarning[] = []
  const gates: Feature<LineString>[] = []
  const points: Feature<Point>[] = []
  const exactPoints: Feature<Point>[] = []
  const leftSegments: Feature<LineString>[] = []
  const rightSegments: Feature<LineString>[] = []
  
  const named = findNamedPoints(input)
  const { sp, tps, fp, exactPointFeatures } = computeExactWaypoints(input, track, warnings)
  exactPoints.push(...exactPointFeatures)
  
  // Add SP point label
  if (named.sp) points.push(point([named.sp[0], named.sp[1]], { name: 'SP', role: 'waypoint' }) as Feature<Point>)
  if (sp && spAfter === 0) {
    const { point: at, segmentIndex, bearing } = startInPoint(track, sp)
    if (isSpanOnMain(segmentIndex, segmentIndex, sourceSegIdx, gapAfterIndex, mainSegmentIndexSet)) {
      gates.push(buildGateAtPoint(at, bearing, leftDistanceM, rightDistanceM))
    }
  } else if (sp) {
    const idx = nearestTrackIndex(track, sp)
    // Clamp to the SP→TP1 leg. A first leg shorter than spAfter used to put
    // this gate beyond TP 1, collapsing the corridor into a backwards stub.
    const nextAfterSp = tps[0]?.coord ?? fp
    const spOffset = nextAfterSp ? clampedGateOffset(track, idx, nearestTrackIndex(track, nextAfterSp), toMetres(spAfter, unit)) : { offsetM: toMetres(spAfter, unit), clamped: false, legM: 0 }
    if (spOffset === null) {
      warnings.push({ key: 'noGate', from: 'SP', gate: spAfter, ...unitOfWarning(unit) })
    } else {
      if (spOffset.clamped) warnings.push(clampWarning('SP', tps[0]?.name ?? 'FP', spAfter, unit, spOffset))
      const gate = maybeBuildGateFromStartIdxDistance(track, idx, spOffset.offsetM, leftDistanceM, rightDistanceM, sourceSegIdx, gapAfterIndex, mainSegmentIndexSet)
      if (gate) gates.push(gate)
    }
  }
  
  // Add TP point labels and gates 1NM AFTER each TP
  for (let i = 0; i < tps.length; i++) {
    const tp = tps[i]
    // add visual label at provided label position
    const labelTp = named.tps[i]
    if (labelTp) {
      points.push(point([labelTp.coord[0], labelTp.coord[1]], { name: labelTp.name, role: 'waypoint' }) as Feature<Point>)
    }
    const idx = nearestTrackIndex(track, tp.coord)
    // Same clamp, against whichever waypoint follows this one.
    const nextAfterTp = tps[i + 1]?.coord ?? fp
    const tpOffset = nextAfterTp ? clampedGateOffset(track, idx, nearestTrackIndex(track, nextAfterTp), toMetres(tpAfter, unit)) : { offsetM: toMetres(tpAfter, unit), clamped: false, legM: 0 }
    if (tpOffset === null) {
      warnings.push({ key: 'noGate', from: tp.name, gate: tpAfter, ...unitOfWarning(unit) })
    } else {
      if (tpOffset.clamped) warnings.push(clampWarning(tp.name, tps[i + 1]?.name ?? 'FP', tpAfter, unit, tpOffset))
      const gate = maybeBuildGateFromStartIdxDistance(track, idx, tpOffset.offsetM, leftDistanceM, rightDistanceM, sourceSegIdx, gapAfterIndex, mainSegmentIndexSet)
      if (gate) gates.push(gate)
    }
  }
  
  // Add FP point label (no gate after FP)
  if (named.fp) points.push(point([named.fp[0], named.fp[1]], { name: 'FP', role: 'waypoint' }) as Feature<Point>)
  
  // Generate segmented corridors with forbidden zones using exact waypoints
  if (track.length >= 2) {
    const corridorSegments = generateSegmentedCorridors(track, { sp, tps, fp }, leftDistanceM, rightDistanceM, input, sourceSegIdx, gapAfterIndex, mainSegmentIndexSet, segments, dashedSegmentIndices, config)
    leftSegments.push(...corridorSegments.leftSegments)
    rightSegments.push(...corridorSegments.rightSegments)
    warnings.push(...corridorSegments.warnings)
    // Note: endGates are available in corridorSegments.endGates if needed
  } else {
    warnings.push({ key: 'noGeometry' })
  }

  // Everything a reader needs in order to distrust this map, in one place.
  warnings.push(...unrecognisedWarnings(named.unrecognised))
  for (const run of diagnostics.mergedDashRuns) {
    const dashLen = Math.round(run.dashLengthMinM) === Math.round(run.dashLengthMaxM)
      ? `${Math.round(run.dashLengthMinM)} m`
      : `${Math.round(run.dashLengthMinM)}-${Math.round(run.dashLengthMaxM)} m`
    warnings.push({ key: 'dashesJoined', count: run.dashes, length: dashLen, total: (run.spanM / 1000).toFixed(1) })
  }
  if (diagnostics.gapCount > 0) {
    warnings.push({ key: 'gaps', count: diagnostics.gapCount })
  }

  return { gates, points, exactPoints, leftSegments, rightSegments, warnings }
}


