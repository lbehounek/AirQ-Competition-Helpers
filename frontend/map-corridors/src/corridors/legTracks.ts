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
import { calculateDistance, extractAllSegments, isDashedConnectorLine, mergeDashRuns, type LonLatAlt } from './segments'
import { nearestOnPiece } from './polylineDistance'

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

/**
 * Track that two legs may share before they count as using the same line.
 * Neighbouring legs meet in a point; anything longer belongs to one of them.
 */
const SHARED_TOLERANCE_M = 50

/** Two places closer than this are the same point drawn twice. */
const SAME_POINT_M = 1

/**
 * Price of a metre flown along a line, where a metre without a line costs 1. Low,
 * so that a long curve is always cheaper than a jump. Not zero, so that of two
 * complete ways the shorter wins. Against the direction of the drawing it costs a
 * little more: on a course that ends where it began and has one turning point,
 * both directions fit and only the drawing tells which one is flown.
 */
const DRAWN_COST = 0.001
const DRAWN_BACKWARDS_COST = 0.00101

/** Price of a later pass of the same waypoint, so that of two equal ones the earlier wins despite rounding. */
const LATER_PASS_COST = 0.01

/** One line of the file with the distance from its start to each vertex, in metres. */
type DrawnLine = { vertices: LonLatAlt[]; alongM: number[]; lengthM: number }

/** A place on a line; `offsetM` is how far the waypoint lies from it. */
type Place = { line: number; alongM: number; offsetM: number }

/** A place and the direction in which the course passes it: along the drawing or against it. */
type Pass = Place & { forward: boolean }

/** A stretch flown along one line; `toM < fromM` means against the drawing. */
type Run = { line: number; fromM: number; toM: number }

/** A way from one waypoint to the next: the lines it follows and how much of it is not drawn. */
type Way = { runs: Run[]; drawnM: number; undrawnM: number; cost: number }

/**
 * The lines of the course that can be flown along: dashed legs joined, gates and
 * short decorations left out. The same choice as in `buildContinuousTrackWithSources`.
 */
function drawnLines(course: GeoJSON): DrawnLine[] {
  return mergeDashRuns(extractAllSegments(course)).segments
    .filter(segment => !isDashedConnectorLine(segment.coordinates))
    .map(({ coordinates }) => {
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

/** The stretch of `run` as a rising pair of distances from the start of its line. */
const stretch = ({ fromM, toM }: Run): [number, number] => [Math.min(fromM, toM), Math.max(fromM, toM)]

/** How many metres of track two runs have in common. */
function sharedM(a: Run, b: Run): number {
  if (a.line !== b.line) return 0
  const [aLo, aHi] = stretch(a)
  const [bLo, bHi] = stretch(b)
  return Math.max(0, Math.min(aHi, bHi) - Math.max(aLo, bLo))
}

/** Whether two sets of runs use the same track, beyond meeting in a waypoint. */
const overlap = (a: readonly Run[], b: readonly Run[]): boolean =>
  a.some(run => b.some(other => sharedM(run, other) > SHARED_TOLERANCE_M))

/**
 * The search for ways over one set of lines. Lines are entered and left only at
 * their ends; from the end of one line the way may jump, undrawn, to an end of any
 * other. That is what makes the stored order and direction of the lines irrelevant.
 */
function wayFinder(lines: DrawnLine[]) {
  const count = lines.length
  // The ends of the lines: `2 * line` is the start, `2 * line + 1` the last vertex.
  const ends = lines.flatMap(({ vertices }) => [vertices[0], vertices[vertices.length - 1]])
  const jumpM = ends.map(a => ends.map(b => calculateDistance(a, b)))
  // A whole line flown one way, numbered by the end where it is left.
  const leftAt = (line: number, forward: boolean) => 2 * line + (forward ? 1 : 0)
  const enteredAt = (line: number, forward: boolean) => 2 * line + (forward ? 0 : 1)
  const costOf = (run: Run) => Math.abs(run.toM - run.fromM) * (run.toM < run.fromM ? DRAWN_BACKWARDS_COST : DRAWN_COST)

  /**
   * The cheapest ways out of `from` that do not use the `taken` stretches.
   * Returns a function giving the way to one pass of the next waypoint, or null
   * when there is none. One search serves all passes of that waypoint.
   */
  return (from: Pass, taken: readonly Run[]) => {
    const isFree = (run: Run) => !overlap([run], taken)
    const exitM = from.forward ? lines[from.line].lengthM : 0
    const firstRun: Run = { line: from.line, fromM: from.alongM, toM: exitM }
    const exit = leftAt(from.line, from.forward)

    // Dijkstra over whole lines. `cost[end]` is the price of standing at `end`
    // after flying its line; `cameFrom` is the end where the previous line was left.
    const cost = new Array<number>(2 * count).fill(Infinity)
    const cameFrom = new Array<number>(2 * count).fill(-1)
    const wholeRun = (end: number): Run => {
      const line = end >> 1
      const forward = end % 2 === 1
      return { line, fromM: forward ? 0 : lines[line].lengthM, toM: forward ? lines[line].lengthM : 0 }
    }
    const canLeave = isFree(firstRun)
    if (canLeave) {
      const open = new Set<number>()
      const wholeCost = new Array<number>(2 * count).fill(Infinity)
      for (let end = 0; end < 2 * count; end++) {
        const run = wholeRun(end)
        // The line it starts on is not flown again as a whole.
        if (run.line === from.line || !isFree(run)) continue
        wholeCost[end] = costOf(run)
        cost[end] = costOf(firstRun) + jumpM[exit][enteredAt(run.line, end % 2 === 1)] + wholeCost[end]
        open.add(end)
      }
      while (open.size > 0) {
        let here = -1
        for (const end of open) if (here < 0 || cost[end] < cost[here]) here = end
        open.delete(here)
        for (const end of open) {
          const viaHere = cost[here] + jumpM[here][enteredAt(end >> 1, end % 2 === 1)] + wholeCost[end]
          if (viaHere < cost[end]) { cost[end] = viaHere; cameFrom[end] = here }
        }
      }
    }

    return (to: Pass): Way | null => {
      if (to.line === from.line && to.forward === from.forward) {
        const run: Run = { line: from.line, fromM: from.alongM, toM: to.alongM }
        const ahead = to.forward ? run.toM >= run.fromM : run.toM <= run.fromM
        if (ahead) {
          return isFree(run)
            ? { runs: [run], drawnM: Math.abs(run.toM - run.fromM), undrawnM: 0, cost: costOf(run) }
            : null
        }
      }
      if (!canLeave) return null
      const lastRun: Run = { line: to.line, fromM: to.forward ? 0 : lines[to.line].lengthM, toM: to.alongM }
      if (!isFree(lastRun)) return null
      const entry = enteredAt(to.line, to.forward)
      let last = exit
      let best = costOf(firstRun) + jumpM[exit][entry]
      for (let end = 0; end < 2 * count; end++) {
        if (cost[end] + jumpM[end][entry] < best) { best = cost[end] + jumpM[end][entry]; last = end }
      }
      const runs = [lastRun]
      const left: number[] = []
      for (let end = last; end !== exit && end >= 0; end = cameFrom[end]) { runs.unshift(wholeRun(end)); left.unshift(end) }
      runs.unshift(firstRun)
      // Turning round on a line and flying it back is not a way of one leg.
      if (runs.some((run, i) => runs.slice(i + 1).some(other => overlap([run], [other])))) return null
      const drawnM = runs.reduce((sum, run) => sum + Math.abs(run.toM - run.fromM), 0)
      let undrawnM = 0
      let at = exit
      for (const end of [...left, -1]) {
        undrawnM += jumpM[at][end < 0 ? entry : enteredAt(end >> 1, end % 2 === 1)]
        at = end
      }
      return { runs, drawnM, undrawnM, cost: undrawnM + runs.reduce((sum, run) => sum + costOf(run), 0) }
    }
  }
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
 * `taken[i]` are stretches leg `i` must not use.
 */
function chooseWays(
  findWays: ReturnType<typeof wayFinder>,
  waypoints: ReadonlyArray<{ coord: LonLat }>,
  places: Place[][],
  taken: Run[][],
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
      const straightM = calculateDistance(waypoints[from].coord, waypoints[waypoint].coord) + MIN_UNDRAWN_LIMIT_M
      for (const previous of earlier) {
        const wayTo = findWays(previous.pass, from === waypoint - 1 ? taken[from] : [])
        for (const node of nodes) {
          const way = wayTo(node.pass)
          const cost = previous.cost + node.own + Math.min(way?.cost ?? Infinity, straightM)
          if (cost < node.cost) { node.cost = cost; node.previous = previous; node.way = way }
        }
      }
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
 */
export function buildLegTracks(course: GeoJSON, waypoints: ReadonlyArray<{ coord: LonLat }>): (LonLat[] | null)[] {
  const lines = drawnLines(course)
  const legs = waypoints.slice(1)
  if (lines.length === 0) return legs.map(() => null)

  const findWays = wayFinder(lines)
  const places = waypoints.map(w => placesOf(lines, w.coord))
  const taken: Run[][] = legs.map(() => [])
  /** The ways that really are drawn; the others leave the leg a straight line. */
  const drawnWays = () => chooseWays(findWays, waypoints, places, taken).map((way, i) => {
    const straightM = calculateDistance(waypoints[i].coord, legs[i].coord)
    return way && way.undrawnM <= Math.max(MAX_UNDRAWN_SHARE * straightM, MIN_UNDRAWN_LIMIT_M) ? way : null
  })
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
