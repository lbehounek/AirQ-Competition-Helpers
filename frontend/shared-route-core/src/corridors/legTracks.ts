// Cuts the drawn course into one piece of track per leg, so that a photo can be
// assigned to a leg by the line the crew really flies instead of by the straight
// line between the two turning points (LMC-N01).
//
// The lines of a course file say nothing reliable about the order and the
// direction of flight: planners draw each leg as a line of its own, sometimes
// from the far end, and store them as they come. Only the waypoints are ordered.
// So every leg looks for its own way along the lines, forwards or backwards, and
// a leg that has none stays a straight line (2026-12-29; before, a line drawn
// backwards became a part of the neighbouring leg).

import type { GeoJSON } from 'geojson'
import { declaredTracks } from './declaredCourse'
import { calculateDistance, extractAllSegments, isDashedConnectorLine, mergeDashRuns, type LonLatAlt } from './segments'
import { isPoint } from './isPoint'
import { METRES_PER_DEGREE } from './pointGrid'
import { nearestOnPiece } from './polylineDistance'
import {
  overlap, SHARED_TOLERANCE_M, stretch, TooManyJumps, wayFinder,
  type DrawnLine, type FindWays, type Pass, type Place, type Run, type Way,
} from './waySearch'

type LonLat = [number, number]

/**
 * How far from the drawn track a waypoint may lie and still be placed on it.
 * Same limit as the snapping of labels in preciseCorridor.ts. A waypoint
 * further away has no track of its own, so its legs stay straight lines.
 */
const MAX_WAYPOINT_OFFSET_M = 500

/**
 * How much of a leg may be missing in the drawing: half of the straight distance
 * between its waypoints, or this many metres on a short leg. With more than that
 * the lines found do not lead along the leg, they only lie somewhere near it.
 */
const MAX_UNDRAWN_SHARE = 0.5
const MIN_UNDRAWN_LIMIT_M = 500

/** How many metres of a leg may be missing in the drawing when its waypoints are `straightM` apart. */
const maxUndrawnM = (straightM: number): number => Math.max(MAX_UNDRAWN_SHARE * straightM, MIN_UNDRAWN_LIMIT_M)

/** Two places closer than this are the same point drawn twice. */
const SAME_POINT_M = 1

/** Price of a later pass of the same waypoint, so that of two equal ones the earlier wins despite rounding. */
const LATER_PASS_COST = 0.01

/**
 * From this many lines on, those far from the route are left out before the search. A
 * course drawn leg by leg has tens of lines, dashed and undashed; hundreds mean that
 * something else is in the file too. Below it nothing is left out, not even a line
 * nobody would expect to be flown.
 */
const MANY_LINES = 300

/**
 * How far from the straight leg a line may lie and still be part of it: as far as the
 * leg is long, but at least this. A half circle flown between two waypoints reaches
 * only half as far.
 */
const MIN_REACH_M = 10_000

/** Whether the box around `line` comes near enough to one of the straight legs. */
function isNearRoute(line: LonLatAlt[], waypoints: ReadonlyArray<{ coord: LonLat }>): boolean {
  const [west, east, south, north] = boxOf(line)
  return waypoints.slice(1).some(({ coord: to }, i) => {
    const from = waypoints[i].coord
    const [legWest, legEast, legSouth, legNorth] = boxOf([from, to])
    const reachLat = Math.max(MIN_REACH_M, calculateDistance(from, to)) / METRES_PER_DEGREE
    const reachLng = reachLat / Math.cos((from[1] * Math.PI) / 180)
    return west <= legEast + reachLng && east >= legWest - reachLng
      && south <= legNorth + reachLat && north >= legSouth - reachLat
  })
}

/** The box around some points: west, east, south, north. */
function boxOf(points: ReadonlyArray<LonLatAlt | LonLat>): [number, number, number, number] {
  let [west, east, south, north] = [Infinity, -Infinity, Infinity, -Infinity]
  for (const [lng, lat] of points) {
    west = Math.min(west, lng)
    east = Math.max(east, lng)
    south = Math.min(south, lat)
    north = Math.max(north, lat)
  }
  return [west, east, south, north]
}

/**
 * The lines of the course that can be flown along: dashed legs joined, gates and
 * short decorations left out. The same choice as in `buildContinuousTrackWithSources`,
 * and of very many lines only those near the route.
 *
 * A point that is none is left out. A stored competition is not checked point by point, and
 * a distance that is not a number made the search for the way endless: the map froze while
 * the page rendered (2026-12-30).
 */
function drawnLines(course: GeoJSON, waypoints: ReadonlyArray<{ coord: LonLat }>): DrawnLine[] {
  const segments = extractAllSegments(course)
    .map(segment => ({ ...segment, coordinates: segment.coordinates.filter(isPoint) }))
    .filter(({ coordinates }) => coordinates.length > 1)
  const lines = mergeDashRuns(segments).segments
    .map(({ coordinates }) => coordinates)
    .filter(coordinates => !isDashedConnectorLine(coordinates))
  const useful = lines.length < MANY_LINES ? lines : lines.filter(line => isNearRoute(line, waypoints))
  return useful.map(coordinates => {
    const alongM = [0]
    for (let i = 1; i < coordinates.length; i++) {
      alongM.push(alongM[i - 1] + calculateDistance(coordinates[i - 1], coordinates[i]))
    }
    return { vertices: coordinates, alongM, lengthM: alongM[alongM.length - 1] }
  })
}

/**
 * Every place where a line comes closest to `waypoint`, in the order of the file.
 *
 * There can be more than one: a course that crosses itself or passes near itself
 * passes the waypoint several times, and only the order of the whole route tells
 * which pass is meant.
 */
function placesOf(lines: DrawnLine[], waypoint: LonLat): Place[] {
  return lines.flatMap(({ vertices, alongM }, line) => {
    const nearest = vertices.slice(1).map((vertex, i) => nearestOnPiece(waypoint, vertices[i], vertex))
    const places: Place[] = []
    nearest.forEach(({ distanceM, t }, i) => {
      if (distanceM > MAX_WAYPOINT_OFFSET_M) return
      // Only local minima: the neighbouring pieces of the same pass are not places
      // of their own.
      if (distanceM > (nearest[i - 1]?.distanceM ?? Infinity)) return
      if (distanceM > (nearest[i + 1]?.distanceM ?? Infinity)) return
      const at = alongM[i] + t * (alongM[i + 1] - alongM[i])
      // The vertex shared by two pieces is found twice.
      const previous = places[places.length - 1]
      if (previous && at - previous.alongM < 1e-3) return
      places.push({ line, alongM: at, offsetM: distanceM })
    })
    return places
  })
}

/**
 * The way of every leg, chosen for the whole route at once: each waypoint gets one
 * place on the lines and one direction, so that the way into it goes on out of it,
 * with the smallest sum of offsets and undrawn jumps. `null` for a leg next to a
 * waypoint without a place, and for a leg with no way.
 *
 * WHY not simply the nearest place for each waypoint: where the course crosses
 * itself the nearest place can be the other pass, and the leg would then contain a
 * whole loop that belongs to other legs. Offsets are compared in whole metres, so
 * that at a crossing rounding noise does not decide; the earlier pass then wins.
 *
 * `taken[i]` are stretches leg `i` must not use. `known` keeps the ways found, because
 * the choice is made again whenever one leg loses a stretch and the search is the
 * expensive part; the ways of the other legs are still the same.
 */
function chooseWays(
  findWays: FindWays,
  waypoints: ReadonlyArray<{ coord: LonLat }>,
  places: Place[][],
  taken: Run[][],
  known: Map<string, (Way | null)[]>,
): (Way | null)[] {
  type Node = { pass: Pass; cost: number; previous: Node | null; way: Way | null }
  const out = waypoints.slice(1).map((): Way | null => null)
  const nodesOf: (Node[] | null)[] = waypoints.map(() => null)
  let before: { waypoint: number; nodes: Node[] } | null = null
  places.forEach((candidates, waypoint) => {
    // A waypoint beside every line is passed over; the order still holds around it.
    if (candidates.length === 0) return
    const nodes = candidates.flatMap((place, k) => [true, false].map((forward): Node =>
      ({ pass: { ...place, forward }, cost: Infinity, previous: null, way: null })).map(node =>
      ({ ...node, own: Math.round(place.offsetM) + k * LATER_PASS_COST })))
    if (!before) {
      for (const node of nodes) node.cost = node.own
    } else {
      const { waypoint: from, nodes: earlier } = before
      // A leg that is not drawn costs its straight length, so that a missing line
      // does not push its waypoints to other places.
      const straightM = calculateDistance(waypoints[from].coord, waypoints[waypoint].coord)
      const notDrawnCost = straightM + MIN_UNDRAWN_LIMIT_M
      const forbidden = from === waypoint - 1 ? taken[from] : []
      earlier.forEach((previous, pass) => {
        // The passes of a waypoint are always the same and in the same order.
        const key = `${waypoint} ${pass} ${forbidden.length}`
        const ways = known.get(key)
          ?? findWays(previous.pass, nodes.map(node => node.pass), forbidden, maxUndrawnM(straightM))
        known.set(key, ways)
        nodes.forEach((node, i) => {
          const way = ways[i]
          const cost = previous.cost + node.own + Math.min(way?.cost ?? Infinity, notDrawnCost)
          if (cost < node.cost) { node.cost = cost; node.previous = previous; node.way = way }
        })
      })
    }
    before = { waypoint, nodes }
    nodesOf[waypoint] = nodes
  })
  let node: Node | null = null
  for (let i = waypoints.length - 1; i > 0; i--) {
    const nodes = nodesOf[i]
    if (!nodes) continue
    node ??= nodes.reduce((best, n) => (n.cost < best.cost ? n : best))
    if (nodesOf[i - 1]) out[i - 1] = node.way
    node = node.previous
  }
  return out
}

/** The point `atM` metres from the start of a line, with the vertices before it counted in `index`. */
function pointAt({ vertices, alongM }: DrawnLine, atM: number): LonLat {
  let i = 1
  while (i < vertices.length - 1 && alongM[i] < atM) i++
  const lengthM = alongM[i] - alongM[i - 1]
  const t = lengthM === 0 ? 0 : (atM - alongM[i - 1]) / lengthM
  return [
    vertices[i - 1][0] + (vertices[i][0] - vertices[i - 1][0]) * t,
    vertices[i - 1][1] + (vertices[i][1] - vertices[i - 1][1]) * t,
  ]
}

/** The coordinates of one run, in the direction of flight. */
function coordinatesOf(lines: DrawnLine[], run: Run): LonLat[] {
  const line = lines[run.line]
  const [lo, hi] = stretch(run)
  const inner = line.vertices.filter((_, i) => line.alongM[i] > lo && line.alongM[i] < hi).map((v): LonLat => [v[0], v[1]])
  const rising = [pointAt(line, lo), ...inner, pointAt(line, hi)]
  return run.toM < run.fromM ? rising.reverse() : rising
}

/** `tracks[i]` leads along leg `i`; `tooManyLines` is their number when the search gave up, else null. */
export type LegTracks = { tracks: (LonLat[] | null)[]; tooManyLines: number | null }

/**
 * The drawn track of every leg `waypoints[i] → waypoints[i + 1]`, or `null` where
 * the file has no usable track for it (the caller then uses the straight line).
 * Each track starts and ends exactly in the waypoints, so neighbouring legs meet.
 *
 * The lines may be stored in any order and drawn in any direction. A line that is
 * not needed (a diversion, a border) belongs to no leg.
 *
 * `null` happens for a waypoint more than 500 m from any line, and for a leg that
 * is mostly not drawn. The lines of one leg are never given to another: when two
 * legs want the same stretch, it stays with the one that is drawn more completely,
 * and the other has to do without it. Otherwise a leg missing in the file would
 * run back along its neighbours and take their photos.
 *
 * With thousands of lines drawn over each other the search would freeze the page.
 * It then gives up: every leg stays a straight line and `tooManyLines` says so, for
 * the warning beside the map.
 *
 * A course that declares its legs is not searched at all, see declaredCourse.ts.
 */
function findLegTracks(course: GeoJSON, waypoints: ReadonlyArray<{ coord: LonLat }>): LegTracks {
  const declared = declaredTracks(course, waypoints)
  if (declared) return { tracks: declared, tooManyLines: null }
  const lines = drawnLines(course, waypoints)
  try {
    return { tracks: tracksAlong(lines, waypoints), tooManyLines: null }
  } catch (err) {
    if (!(err instanceof TooManyJumps)) throw err
    return { tracks: waypoints.slice(1).map(() => null), tooManyLines: lines.length }
  }
}

/** The tracks last found for a course, see `legTracksOf`. */
const lastFound = new WeakMap<GeoJSON, { route: string; found: LegTracks }>()

/**
 * `findLegTracks`, remembered for the last route asked about in each course. The same
 * question comes twice: when the course is prepared, for its warnings, and when the
 * photos are assigned. The course object is never changed in place.
 */
export function legTracksOf(course: GeoJSON, waypoints: ReadonlyArray<{ coord: LonLat }>): LegTracks {
  const route = JSON.stringify(waypoints.map(w => w.coord))
  const known = lastFound.get(course)
  if (known?.route === route) return known.found
  const found = findLegTracks(course, waypoints)
  lastFound.set(course, { route, found })
  return found
}

/** The drawn track of every leg, see `findLegTracks`. */
export const buildLegTracks = (course: GeoJSON, waypoints: ReadonlyArray<{ coord: LonLat }>): LegTracks['tracks'] =>
  legTracksOf(course, waypoints).tracks

/** The tracks of all legs along `lines`. Throws `TooManyJumps` when the search would take too long. */
function tracksAlong(lines: DrawnLine[], waypoints: ReadonlyArray<{ coord: LonLat }>): LegTracks['tracks'] {
  const legs = waypoints.slice(1)
  if (lines.length === 0) return legs.map(() => null)

  const findWays = wayFinder(lines)
  const places = waypoints.map(w => placesOf(lines, w.coord))
  const taken: Run[][] = legs.map(() => [])
  const known = new Map<string, (Way | null)[]>()
  const drawnWays = () => chooseWays(findWays, waypoints, places, taken, known)
  let ways = drawnWays()
  // Every round forbids one leg a stretch it wanted, so this ends; the limit only
  // guards against a course nobody can draw.
  for (let round = 0; round < legs.length * legs.length; round++) {
    const loser = legWithoutRight(ways)
    if (!loser) break
    taken[loser.leg].push(...loser.runs)
    ways = drawnWays()
  }

  return ways.map((way, i) => {
    if (!way) return null
    // A waypoint at the end of a line starts the next leg on the next line, not
    // with a point of the line that ends there.
    const flown = way.runs.filter(run => Math.abs(run.toM - run.fromM) > SAME_POINT_M)
    const runs = flown.length > 0 ? flown : way.runs
    const [from, to] = [waypoints[i].coord, legs[i].coord]
    // Vertices of the line in the waypoint itself, give or take a few centimetres,
    // would let one leg reach past the turn. A photo on the outer side of the turn
    // is equally far from both legs and must stay so.
    const between = runs.flatMap(run => coordinatesOf(lines, run)).filter(c =>
      calculateDistance(c, from) > SAME_POINT_M && calculateDistance(c, to) > SAME_POINT_M)
    return [from, ...between, to]
  })
}

/**
 * The first leg that uses track belonging to another one, with that track, or null.
 * Of two such legs the one with more undrawn metres is wrong, and of two complete
 * ones the longer: a leg that borrows the lines of others flies a detour.
 */
function legWithoutRight(ways: (Way | null)[]): { leg: number; runs: Run[] } | null {
  for (let a = 0; a < ways.length; a++) {
    for (let b = a + 1; b < ways.length; b++) {
      const [wayA, wayB] = [ways[a], ways[b]]
      if (!wayA || !wayB || !overlap(wayA.runs, wayB.runs)) continue
      const undrawnDifference = wayA.undrawnM - wayB.undrawnM
      const aIsWrong = Math.abs(undrawnDifference) > SHARED_TOLERANCE_M
        ? undrawnDifference > 0
        : wayA.drawnM > wayB.drawnM
      return aIsWrong ? { leg: a, runs: wayB.runs } : { leg: b, runs: wayA.runs }
    }
  }
  return null
}
