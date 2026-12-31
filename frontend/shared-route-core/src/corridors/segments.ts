import type { FeatureCollection, GeoJSON, LineString, MultiLineString, GeometryCollection } from 'geojson'
import { gridOf } from './pointGrid'

export type LonLatAlt = [number, number, number?]

export type Segment = {
  index: number
  coordinates: LonLatAlt[]
}

/**
 * What the track builder had to do to the input to make a usable track.
 *
 * Every one of these used to happen silently, which is why the MZB 2026 rally
 * shipped a map with five wrong legs and nobody could produce a failing file:
 * the app rendered a plausible-looking course and said nothing. Callers are
 * expected to surface these to the user.
 */
export type TrackDiagnostics = {
  /** Isolated short lines discarded as map decoration (arrowheads, ticks). */
  droppedShortSegments: number
  /** Dashed legs reconstructed into continuous track — see mergeDashRuns. */
  mergedDashRuns: Array<{ dashes: number, dashLengthMinM: number, dashLengthMaxM: number, spanM: number }>
  /** Straight chords welded across a real discontinuity in the source. */
  gapCount: number
}

/** Distance of two points on the ground in metres (haversine; the altitude is ignored). */
export function calculateDistance(coord1: LonLatAlt, coord2: LonLatAlt): number {
  const [lon1, lat1] = coord1
  const [lon2, lat2] = coord2
  const R = 6371000
  const lat1Rad = lat1 * Math.PI / 180
  const lat2Rad = lat2 * Math.PI / 180
  const deltaLat = (lat2 - lat1) * Math.PI / 180
  const deltaLon = (lon2 - lon1) * Math.PI / 180
  const a = Math.sin(deltaLat / 2) ** 2 + Math.cos(lat1Rad) * Math.cos(lat2Rad) * Math.sin(deltaLon / 2) ** 2
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
  return R * c
}

/** Initial great-circle bearing a to b, degrees clockwise from north. */
function bearingBetween(a: LonLatAlt, b: LonLatAlt): number {
  const lat1 = a[1] * Math.PI / 180
  const lat2 = b[1] * Math.PI / 180
  const dLon = (b[0] - a[0]) * Math.PI / 180
  const y = Math.sin(dLon) * Math.cos(lat2)
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon)
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360
}

/** Smallest absolute angle between two bearings, 0..180. */
function bearingDelta(a: number, b: number): number {
  return Math.abs(((a - b + 180) % 360 + 360) % 360 - 180)
}

/** Whether a line is a single short stroke: one dash, an arrowhead or a tick, not a leg. */
export function isDashedConnectorLine(coords: LonLatAlt[]): boolean {
  if (coords.length !== 2) return false
  const length = calculateDistance(coords[0], coords[1])
  return length < 500
}

/**
 * A 3-coord LineString in this app's KMLs is almost always a TP gate
 * perpendicular (left → center → right, ~2 km wide). But rally courses
 * authored elsewhere sometimes express a straight-ish leg with 3 vertices
 * (start → waypoint → end), and blindly dropping those hides the whole
 * track for larger courses (user report 2026-04-23: 16-section race).
 *
 * Distinguish by total polyline length: gates are short (≤ 3 km). Real
 * flight legs are always longer — Rally/Precision minimum leg length is
 * well above this threshold.
 */
export function isTpGatePerpendicular(coords: LonLatAlt[]): boolean {
  if (coords.length !== 3) return false
  const total = calculateDistance(coords[0], coords[1]) + calculateDistance(coords[1], coords[2])
  return total < 3000
}

// A run must reach this many dashes before it reads as a dashed leg rather
// than decoration. Two is not enough: RED.kml carries exactly two isolated
// 200 m decorations near FP that must keep being discarded.
const MIN_DASHES_IN_RUN = 3
// Per-step tolerances. Loose enough that a dashed leg drawn along a curve still
// reads as one run; far too tight for unrelated decoration, which does not
// repeat, does not match length, and does not continue its neighbour's heading.
const DASH_LENGTH_TOLERANCE = 0.25
const DASH_BEARING_TOLERANCE_DEG = 30
// Every gap in the real MZB file measures gap/dash = 1.00 exactly. 1.5 leaves
// half a dash of headroom for uneven authoring while refusing to swallow a
// genuine discontinuity: anything wider stays a gap chord, so isSpanOnMain can
// still refuse to draw a corridor across it. At the old value of 3 a 3.8 km
// jump between MZB's 1267 m dashes would have been welded into ordinary track,
// destroying the very guarantee the gap check exists to provide.
const MAX_GAP_TO_DASH_RATIO = 1.5
// Up to this length dashes are joined whatever their order and direction in the
// file. Above it a piece could be a whole leg. The longest dashes seen are 1267 m
// (MZB 2026).
const MAX_DASH_M = 2000
// Two vertices closer than this are the same point drawn twice.
const COINCIDENT_VERTEX_M = 1
// Mirrors the 50 m weld threshold in buildContinuousTrackWithSources: a gap at
// least this wide is what would have become a gap chord.
const WELD_THRESHOLD_M = 50
// How wide the spaces must be, relative to the dashes, before a run counts as a
// DASHED leg rather than a solid line the exporter happened to chop up.
//
// In these KMLs "dashed" means an UNDRAWN scenic leg — the author broke the line
// on purpose, so the gaps are comparable to the dashes (every gap in MZB 2026
// measures gap/dash = 1.00 exactly). Pieces that TOUCH are drawn, just split,
// and must keep their corridor. Digitising slop — a 50 m seam between 11 km
// pieces — is also drawn. A quarter of the dash length separates all three
// cases with room to spare.
const MIN_GAP_TO_DASH_RATIO = 0.25

/**
 * Rebuild legs that the course author drew as a *dashed line*.
 *
 * KML has no dash style that survives export from every planning tool, so
 * authors draw a dashed leg literally: N separate 2-point LineStrings laid
 * end-to-gap-to-end along the leg. The MZB 2026 rally drew five of its eight
 * legs this way, in dashes of 200-1267 m.
 *
 * That representation defeats both downstream rules at once. Dashes under
 * 500 m are deleted outright by isDashedConnectorLine, so the leg's geometry
 * vanishes and the track builder welds a straight chord across two turning
 * points — on MZB, an 11.6 km chord from TP 4 to TP 6 that left TP 5 with no
 * track within 7.7 km and drew a corridor straight past it. Dashes *over*
 * 500 m survive, but every inter-dash space becomes a gap chord, so no
 * corridor can be built along the leg at all. Either way the leg is lost.
 *
 * So: detect the dash pattern before either rule runs and splice each run back
 * into one continuous segment. The discriminator is NOT length and NOT shared
 * endpoints — dashes deliberately do not touch, which is why the "shares an
 * endpoint with its neighbours" heuristic proposed during the investigation
 * would not have fixed this file. It is *repetition*: three or more
 * consecutive short lines of near-equal length, each continuing the previous
 * one's heading across a gap no wider than a few dash lengths. Decoration
 * never does that.
 *
 * All dash endpoints are kept, in order, so a dashed leg drawn along a curve
 * keeps its shape instead of collapsing to a chord.
 *
 * Dashes up to `MAX_DASH_M` are found by `linkDashes` wherever they are stored and
 * whichever way they are drawn (2026-12-29). Longer pieces could be whole legs, so
 * they have to follow one another in the file, in the direction of flight.
 */
export function mergeDashRuns(allSegments: Segment[]): { segments: Segment[], merged: TrackDiagnostics['mergedDashRuns'], dashedSegmentIndices: Set<number> } {
  const merged: TrackDiagnostics['mergedDashRuns'] = []
  const out: Segment[] = []
  // Which of the returned segments were spliced back together from a dash run.
  // The geometry is restored so waypoints snap and distances measure correctly,
  // but a leg drawn dashed is a SCENIC leg and must never get a corridor — see
  // generateSegmentedCorridors.
  const dashedSegmentIndices = new Set<number>()

  /** Join the dashes of one leg, given in the order they follow each other, and note what was joined. */
  const splice = (run: Segment[]) => {
    const coordinates: LonLatAlt[] = []
    let maxGapM = 0
    for (const { coordinates: [a, b] } of run) {
      const gapM = coordinates.length === 0 ? Infinity : calculateDistance(coordinates[coordinates.length - 1], a)
      if (coordinates.length > 0) maxGapM = Math.max(maxGapM, gapM)
      // Skip a dash's start vertex when it coincides with the previous dash's
      // end, so a solid polyline that was merely split into pieces does not
      // gain duplicate vertices.
      if (gapM > COINCIDENT_VERTEX_M) coordinates.push(a)
      coordinates.push(b)
    }
    let spanM = 0
    for (let k = 1; k < coordinates.length; k++) spanM += calculateDistance(coordinates[k - 1], coordinates[k])
    // Report the real range. Quoting the first dash alone stated one measured
    // number as if it described all of them, and DASH_LENGTH_TOLERANCE
    // compounds per step, so a long run can end far from where it started.
    const dashLengths = run.map(({ coordinates: [a, b] }) => calculateDistance(a, b))
    merged.push({
      dashes: run.length,
      dashLengthMinM: Math.min(...dashLengths),
      dashLengthMaxM: Math.max(...dashLengths),
      spanM,
    })
    // Keep the lowest index so the merged leg holds the run's position in source
    // order, which sourceSegIdx and mainSegmentIndexSet rely on.
    const index = Math.min(...run.map(dash => dash.index))
    out.push({ index, coordinates })
    // Repair and suppression are NOT the same test. Every short run gets
    // spliced back together above, because the naive pipeline would have
    // destroyed it either way. Only a run whose pieces are genuinely SEPARATED
    // is an undrawn scenic leg that must lose its corridor — attaching that
    // destructive consequence to the repair trigger stripped the corridor off
    // solid legs an exporter had merely chopped into sub-500 m pieces.
    const meanDash = dashLengths.reduce((a, b) => a + b, 0) / dashLengths.length
    if (maxGapM >= MIN_GAP_TO_DASH_RATIO * meanDash) dashedSegmentIndices.add(index)
  }

  // Only 2-point lines participate; anything richer is already real geometry.
  const isDash = (s: Segment) => s.coordinates.length === 2

  const { runs, others } = linkDashes(allSegments)
  runs.forEach(splice)

  // Longer pieces are joined only when they follow one another in the file.
  const segments = others
  let i = 0
  while (i < segments.length) {
    if (!isDash(segments[i])) { out.push(segments[i]); i++; continue }

    // Greedily extend a run of dashes that continue one another.
    let end = i
    // Widest space inside the run, needed to tell a dashed leg (whose spaces
    // would have become gap chords) from a course simply drawn in touching
    // pieces (which needs no repair at all).
    let maxGapInRun = 0
    while (end + 1 < segments.length && isDash(segments[end + 1])) {
      const prev = segments[end].coordinates
      const next = segments[end + 1].coordinates
      const prevLen = calculateDistance(prev[0], prev[1])
      const nextLen = calculateDistance(next[0], next[1])
      // A zero-length dash has no heading to continue, so it cannot extend a run.
      if (prevLen === 0 || nextLen === 0) break
      if (Math.abs(prevLen - nextLen) / Math.max(prevLen, nextLen) > DASH_LENGTH_TOLERANCE) break

      const prevBearing = bearingBetween(prev[0], prev[1])
      if (bearingDelta(prevBearing, bearingBetween(next[0], next[1])) > DASH_BEARING_TOLERANCE_DEG) break

      // The space between dashes must be a forward continuation, not a jump to
      // somewhere else on the map.
      const gap = calculateDistance(prev[1], next[0])
      if (gap > MAX_GAP_TO_DASH_RATIO * prevLen) break
      if (gap > COINCIDENT_VERTEX_M && bearingDelta(prevBearing, bearingBetween(prev[1], next[0])) > DASH_BEARING_TOLERANCE_DEG) break

      if (gap > maxGapInRun) maxGapInRun = gap
      end++
    }

    const run = segments.slice(i, end + 1)
    if (needsSplicing(run, maxGapInRun)) {
      splice(run)
    } else {
      out.push(...run)
    }
    i = end + 1
  }
  // A joined leg takes the place of its first dash in the file.
  out.sort((a, b) => a.index - b.index)

  return { segments: out, merged, dashedSegmentIndices }
}

/**
 * Whether a run of dashes has to be joined: only what the naive pipeline would
 * actually have destroyed. A run of long, touching 2-point legs is an ordinarily
 * authored course: merging it changes nothing, and announcing it as a
 * reconstruction spends the banner's credibility on every file that genuinely
 * needs it.
 */
function needsSplicing(run: Segment[], maxGapM: number): boolean {
  return run.length >= MIN_DASHES_IN_RUN && (
    run.every(dash => isDashedConnectorLine(dash.coordinates)) || // each dash deleted
    maxGapM >= WELD_THRESHOLD_M                                   // each space turned into a gap chord
  )
}

/**
 * Find dashed legs, also with dashes drawn backwards or stored out of order.
 *
 * WHY the order and direction in the file must not matter: dashes under 500 m that
 * were not joined were deleted as decoration. The leg vanished and the turning
 * point at its end moved to the nearest other line. With every line of the MZB 2026
 * course drawn backwards TP 5 ended 7.7 km away, and the photos after it were
 * measured from TP 4 (2026-12-29).
 *
 * Looks only at lines short enough to be dashes, and keeps the same signs of a
 * dashed leg as `mergeDashRuns`: similar length, one heading, spaces not much
 * wider than the dashes, three or more in a row. Two dashes follow each other only
 * when each is the nearest continuation of the other.
 *
 * Returns the runs, each with its dashes turned the same way and in the direction
 * that agrees with the order of the file, and all remaining segments. Both are in
 * the order of the file.
 */
function linkDashes(segments: Segment[]): { runs: Segment[][], others: Segment[] } {
  const dashes = segments.filter(({ coordinates }) => {
    const lengthM = coordinates.length === 2 ? calculateDistance(coordinates[0], coordinates[1]) : 0
    return lengthM > 0 && lengthM <= MAX_DASH_M
  })
  if (dashes.length < MIN_DASHES_IN_RUN) return { runs: [], others: segments }

  // An end of a dash, seen as leaving the dash through it: `2 * dash` its first
  // point, `2 * dash + 1` its second.
  const ends = dashes.flatMap(({ coordinates: [a, b] }) => {
    const lengthM = calculateDistance(a, b)
    return [{ at: a, headingOut: bearingBetween(b, a), lengthM }, { at: b, headingOut: bearingBetween(a, b), lengthM }]
  })
  const otherEnd = (end: number) => end ^ 1
  const sameHeading = (a: number, b: number) => bearingDelta(a, b) <= DASH_BEARING_TOLERANCE_DEG
  const visitCandidates = endsOfSimilarDashes(ends)
  /** The end where the next dash is entered when this one is left through `from`, or -1. */
  const nearest = ends.map((from, i) => {
    let best = -1
    let bestM = Infinity
    /** Remember the end `k` when a dash entered there continues this one better than the best so far. */
    const consider = (k: number) => {
      if (k >> 1 === i >> 1) return
      const to = ends[k]
      const longer = Math.max(from.lengthM, to.lengthM)
      if (Math.abs(from.lengthM - to.lengthM) / longer > DASH_LENGTH_TOLERANCE) return
      if (!sameHeading(from.headingOut, ends[otherEnd(k)].headingOut)) return
      const gapM = calculateDistance(from.at, to.at)
      if (gapM > bestM || gapM > MAX_GAP_TO_DASH_RATIO * Math.min(from.lengthM, to.lengthM)) return
      // Of two equally near the earlier one in the file.
      if (gapM === bestM && k > best) return
      if (gapM > COINCIDENT_VERTEX_M && !sameHeading(from.headingOut, bearingBetween(from.at, to.at))) return
      best = k
      bestM = gapM
    }
    // The nearest places first: where many pieces lie close together, looking through
    // the whole space allowed for every one of them takes seconds.
    for (const share of [1 / 16, 1 / 4, 1]) {
      const radiusM = share * MAX_GAP_TO_DASH_RATIO * from.lengthM
      visitCandidates(from, radiusM, consider)
      if (bestM <= radiusM) break
    }
    return best
  })
  const next = (end: number) => (nearest[end] >= 0 && nearest[nearest[end]] === end ? nearest[end] : -1)

  const used = new Set<number>()
  const runs: Segment[][] = []
  dashes.forEach((_, dash) => {
    if (used.has(dash)) return
    // Walk back to the first dash of the run (or once around a closed one), then
    // forward, turning every dash the way it is passed.
    let entered = 2 * dash
    for (let back = next(entered); back >= 0 && back >> 1 !== dash; back = next(entered)) entered = otherEnd(back)
    const run: { dash: number; segment: Segment }[] = []
    for (let end = entered; end >= 0 && !used.has(end >> 1); end = next(otherEnd(end))) {
      const { index } = dashes[end >> 1]
      used.add(end >> 1)
      run.push({ dash: end >> 1, segment: { index, coordinates: [ends[end].at, ends[otherEnd(end)].at] } })
    }
    const maxGapM = run.slice(1).reduce((widest, { segment }, k) =>
      Math.max(widest, calculateDistance(run[k].segment.coordinates[1], segment.coordinates[0])), 0)
    if (!needsSplicing(run.map(r => r.segment), maxGapM)) return
    const rising = run.filter((r, k) => k > 0 && r.dash > run[k - 1].dash).length
    const ordered = run.map(r => r.segment)
    runs.push(rising * 2 >= run.length - 1
      ? ordered
      : ordered.reverse().map(({ index, coordinates: [a, b] }) => ({ index, coordinates: [b, a] })))
  })
  const joined = new Set(runs.flat().map(s => s.index))
  return { runs, others: segments.filter(s => !joined.has(s.index)) }
}

/** One end of a dash: where it is and how long the dash is. */
type DashEnd = { at: LonLatAlt; lengthM: number }

/**
 * A function that visits every end within `radiusM` where a dash following `from` could
 * begin, which is only one of a similar length. It may visit others too; the caller
 * checks.
 *
 * WHY both: comparing every end with every other one took seconds on a course stored
 * as thousands of two-point lines (review, 2026-12-29). By place alone it still would
 * where many short pieces lie close together, because the space allowed for the longest
 * dash is 3 km. A dash only follows one of its own length, so each class of lengths has
 * a grid of its own.
 */
function endsOfSimilarDashes(ends: readonly DashEnd[]): (from: DashEnd, radiusM: number, visit: (end: number) => void) => void {
  // Two lengths within the tolerance are in the same class or in neighbouring ones. The
  // small reserve is for rounding.
  const step = 1.001 / (1 - DASH_LENGTH_TOLERANCE)
  const classOf = ({ lengthM }: DashEnd) => Math.floor(Math.log(lengthM) / Math.log(step))
  const members = new Map<number, number[]>()
  ends.forEach((end, i) => {
    const sameClass = members.get(classOf(end))
    if (sameClass) sameClass.push(i)
    else members.set(classOf(end), [i])
  })
  const grids = new Map([...members].map(([lengthClass, indices]) =>
    [lengthClass, { indices, visitNear: gridOf(indices.map(i => ends[i].at)) }]))
  return (from, radiusM, visit) => {
    const lengthClass = classOf(from)
    for (const c of [lengthClass - 1, lengthClass, lengthClass + 1]) {
      const grid = grids.get(c)
      grid?.visitNear(from.at, radiusM, k => visit(grid.indices[k]))
    }
  }
}

/** Every drawn line of a file in the order of the file, gate lines left out. */
export function extractAllSegments(input: GeoJSON): Segment[] {
  const segments: Segment[] = []
  let index = 0
  const push = (coords: LonLatAlt[]) => {
    if (!coords || coords.length < 2) return
    if (isTpGatePerpendicular(coords)) return
    segments.push({ index: index++, coordinates: coords })
  }
  function extract(g: unknown) {
    if (!g || typeof g !== 'object') return
    const node = g as { type?: string }
    if (node.type === 'FeatureCollection') {
      for (const f of ((g as FeatureCollection).features ?? [])) extract(f)
    } else if (node.type === 'Feature') {
      extract((g as { geometry?: unknown }).geometry)
    } else if (node.type === 'GeometryCollection') {
      // A KML <MultiGeometry> arrives as a GeometryCollection.
      for (const geom of ((g as GeometryCollection).geometries ?? [])) extract(geom)
    } else if (node.type === 'LineString') {
      push((g as LineString).coordinates as LonLatAlt[])
    } else if (node.type === 'MultiLineString') {
      // A GPX <trk> holding several <trkseg> — what any receiver that pauses
      // recording emits — parses to MultiLineString. Ignoring it left the track
      // empty and made turf throw "coordinates must be an array of two or more
      // positions", so nothing rendered at all.
      for (const line of ((g as MultiLineString).coordinates ?? [])) push(line as LonLatAlt[])
    }
  }
  extract(input)
  return segments
}

/**
 * The lines of a file joined into one track, in the order of the file. Next to each
 * vertex it says which line it came from, and `gapAfterIndex` marks the straight chords
 * that only bridge a gap: nothing may be built along those.
 */
export function buildContinuousTrackWithSources(input: GeoJSON): { track: LonLatAlt[], sourceSegIdx: number[], gapAfterIndex: boolean[], segments: Segment[], mainSegmentIndexSet: Set<number>, dashedSegmentIndices: Set<number>, diagnostics: TrackDiagnostics } {
  const rawSegments = extractAllSegments(input)
  // Reconstruct dashed legs BEFORE the short-line filter, or their dashes are
  // deleted one by one and the leg is gone before anything can notice.
  const { segments: allSegments, merged, dashedSegmentIndices } = mergeDashRuns(rawSegments)
  const mainTrackSegments = allSegments.filter(seg => !isDashedConnectorLine(seg.coordinates))
  const droppedShortSegments = allSegments.length - mainTrackSegments.length
  const sortedSegments = mainTrackSegments.sort((a, b) => a.index - b.index)

  const detailedTrack: LonLatAlt[] = []
  const sourceSegIdx: number[] = []
  const gapAfterIndex: boolean[] = []

  for (let i = 0; i < sortedSegments.length; i++) {
    const segment = sortedSegments[i]
    const coords = segment.coordinates
    if (i === 0) {
      for (let k = 0; k < coords.length; k++) {
        detailedTrack.push(coords[k])
        sourceSegIdx.push(segment.index)
        if (k > 0) gapAfterIndex.push(false)
      }
    } else {
      const lastPoint = detailedTrack[detailedTrack.length - 1]
      const firstPoint = coords[0]
      const distance = calculateDistance(lastPoint, firstPoint)
      if (distance < 50) {
        for (let k = 1; k < coords.length; k++) {
          detailedTrack.push(coords[k])
          sourceSegIdx.push(segment.index)
          gapAfterIndex.push(false)
        }
      } else {
        detailedTrack.push(coords[0])
        sourceSegIdx.push(segment.index)
        gapAfterIndex.push(true)
        for (let k = 1; k < coords.length; k++) {
          detailedTrack.push(coords[k])
          sourceSegIdx.push(segment.index)
          gapAfterIndex.push(false)
        }
      }
    }
  }

  const mainSet = new Set<number>(mainTrackSegments.map(s => s.index))
  return {
    track: detailedTrack,
    sourceSegIdx,
    gapAfterIndex,
    segments: allSegments,
    mainSegmentIndexSet: mainSet,
    dashedSegmentIndices,
    diagnostics: { droppedShortSegments, mergedDashRuns: merged, gapCount: gapAfterIndex.filter(Boolean).length },
  }
}

/** The joined track alone; empty when the file has no usable line. */
export function buildContinuousTrack(input: GeoJSON): LonLatAlt[] {
  return buildContinuousTrackWithSources(input).track
}
