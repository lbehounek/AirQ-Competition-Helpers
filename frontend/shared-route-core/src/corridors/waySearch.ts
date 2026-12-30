// Finds the way of one leg along the drawn lines. `legTracks.ts` asks it for every
// leg of the route.
//
// It has to stay quick for a file with thousands of separate lines (a course exported
// point by point, a map layer drawn beside it): the first version compared every end
// of a line with every other one and froze the page for seconds (review, 2026-12-29).
// The ways found are the same.

import { minHeap } from './minHeap'
import { gridOf } from './pointGrid'
import { calculateDistance, type LonLatAlt } from './segments'

/** One line of the file with the distance from its start to each vertex, in metres. */
export type DrawnLine = { vertices: LonLatAlt[]; alongM: number[]; lengthM: number }

/** A place on a line; `offsetM` is how far the waypoint lies from it. */
export type Place = { line: number; alongM: number; offsetM: number }

/** A place and the direction in which the course passes it: along the drawing or against it. */
export type Pass = Place & { forward: boolean }

/** A stretch flown along one line; `toM < fromM` means against the drawing. */
export type Run = { line: number; fromM: number; toM: number }

/** A way from one waypoint to the next: the lines it follows and how much of it is not drawn. */
export type Way = { runs: Run[]; drawnM: number; undrawnM: number; cost: number }

/**
 * Track that two legs may share before they count as using the same line.
 * Neighbouring legs meet in a point; anything longer belongs to one of them.
 */
export const SHARED_TOLERANCE_M = 50

/**
 * Price of a metre flown along a line, where a metre without a line costs 1. Low,
 * so that a long curve is always cheaper than a jump. Not zero, so that of two
 * complete ways the shorter wins. Against the direction of the drawing it costs a
 * little more: on a course that ends where it began and has one turning point,
 * both directions fit and only the drawing tells which one is flown.
 */
const DRAWN_COST = 0.001
const DRAWN_BACKWARDS_COST = 0.00101

/**
 * The jumps out of a line are looked for in growing circles: this radius first, then
 * always so many times larger. Nearly every jump needed is over a space of a few
 * metres, and the further circles are then never looked at.
 */
const FIRST_RADIUS_M = 60
const RADIUS_GROWTH = 3

/** The stretch of `run` as a rising pair of distances from the start of its line. */
export const stretch = ({ fromM, toM }: Run): [number, number] => [Math.min(fromM, toM), Math.max(fromM, toM)]

/** How many metres of track two runs have in common. */
function sharedM(a: Run, b: Run): number {
  if (a.line !== b.line) return 0
  const [aLo, aHi] = stretch(a)
  const [bLo, bHi] = stretch(b)
  return Math.max(0, Math.min(aHi, bHi) - Math.max(aLo, bLo))
}

/** The runs by the line they are on; a way can follow hundreds of lines, each only once. */
function byLine(runs: readonly Run[]): Map<number, Run[]> {
  const lines = new Map<number, Run[]>()
  for (const run of runs) {
    const onLine = lines.get(run.line)
    if (onLine) onLine.push(run)
    else lines.set(run.line, [run])
  }
  return lines
}

/** Whether two sets of runs use the same track, beyond meeting in a waypoint. */
export function overlap(a: readonly Run[], b: readonly Run[]): boolean {
  if (a.length === 0 || b.length === 0) return false
  const lines = byLine(b)
  return a.some(run => lines.get(run.line)?.some(other => sharedM(run, other) > SHARED_TOLERANCE_M))
}

/** Whether a way uses some track twice, that is turns round and flies it back. */
const turnsBack = (runs: readonly Run[]): boolean =>
  [...byLine(runs).values()].some(onLine =>
    onLine.some((run, i) => onLine.slice(i + 1).some(other => sharedM(run, other) > SHARED_TOLERANCE_M)))

/** The price of flying a run; backwards costs more. */
const costOf = (run: Run) => Math.abs(run.toM - run.fromM) * (run.toM < run.fromM ? DRAWN_BACKWARDS_COST : DRAWN_COST)

// The ends of the lines are numbered: `2 * line` is the start, `2 * line + 1` the last
// vertex. A whole line flown one way is numbered by the end where it is left.
const leftAt = (line: number, forward: boolean) => 2 * line + (forward ? 1 : 0)
const enteredAt = (line: number, forward: boolean) => 2 * line + (forward ? 0 : 1)
/** The other end of the same line. */
const otherEnd = (end: number) => end ^ 1

/**
 * One step of the search, by the price at which it is due.
 * - `look`  look for lines to jump to from the end `at`, in the circle number `circle`
 * - `enter` stand at the end `at` before flying its line, after a jump from `from`
 * - `leave` stand at the end `at` after flying its line
 */
type Step =
  | { cost: number; kind: 'look'; at: number; circle: number }
  | { cost: number; kind: 'enter'; at: number; from: number }
  | { cost: number; kind: 'leave'; at: number }

/**
 * Steps of the same price in the order that makes the result independent of how the
 * circles are cut: first everything that can still offer a jump of this price, and of
 * two lines left at the same price the one earlier in the file.
 */
const ORDER = { look: 0, enter: 1, leave: 2 } as const
const isBefore = (a: Step, b: Step): boolean =>
  a.cost !== b.cost ? a.cost < b.cost : a.kind !== b.kind ? ORDER[a.kind] < ORDER[b.kind] : a.at < b.at

/**
 * How many jumps may be looked at for one course before the search gives up: one to two
 * seconds of work. Our course files need at most 7 thousand, a course with 800 other
 * lines around it 80 thousand and one with 3000 lines 2.5 million (2026-12-29).
 */
export const MAX_JUMPS = 5_000_000

/** Thrown when a course would need more than `MAX_JUMPS`. */
export class TooManyJumps extends Error {}

/** The search for the ways out of one pass of a waypoint, see `wayFinder`. */
export type FindWays = (
  from: Pass,
  targets: readonly Pass[],
  taken: readonly Run[],
  maxCost: number,
) => (Way | null)[]

/**
 * The search for ways over one set of lines. Lines are entered and left only at
 * their ends; from the end of one line the way may jump, undrawn, to an end of any
 * other. That is what makes the stored order and direction of the lines irrelevant.
 *
 * The function returned gives the cheapest way from the pass `from` to each of the
 * `targets` (the passes of the next waypoint) that does not use the `taken`
 * stretches, or null when there is none for at most `maxCost`. It throws
 * `TooManyJumps` when all calls together have looked at more than `maxJumps`.
 */
export function wayFinder(lines: readonly DrawnLine[], maxJumps = MAX_JUMPS): FindWays {
  const count = lines.length
  let jumps = 0
  const ends = lines.flatMap(({ vertices }) => [vertices[0], vertices[vertices.length - 1]])
  const jumpM = (a: number, b: number) => calculateDistance(ends[a], ends[b])
  const visitNear = gridOf(ends)
  /** The run of a whole line that is left at `end`. */
  const wholeRun = (end: number): Run => {
    const line = end >> 1
    const forward = end % 2 === 1
    return { line, fromM: forward ? 0 : lines[line].lengthM, toM: forward ? lines[line].lengthM : 0 }
  }
  const wholeCost = ends.map((_, end) => costOf(wholeRun(end)))

  return (from, targets, taken, maxCost) => {
    const isFree = (run: Run) => !overlap([run], taken)
    const firstRun: Run = { line: from.line, fromM: from.alongM, toM: from.forward ? lines[from.line].lengthM : 0 }
    const exit = leftAt(from.line, from.forward)

    /** The way that never leaves the line, null when it would use taken track, undefined when the target is not ahead. */
    const direct = (to: Pass): Way | null | undefined => {
      if (to.line !== from.line || to.forward !== from.forward) return undefined
      const run: Run = { line: from.line, fromM: from.alongM, toM: to.alongM }
      const isAhead = to.forward ? run.toM >= run.fromM : run.toM <= run.fromM
      if (!isAhead) return undefined
      return isFree(run) ? { runs: [run], drawnM: Math.abs(run.toM - run.fromM), undrawnM: 0, cost: costOf(run) } : null
    }

    const found = targets.map(to => {
      const way = direct(to)
      const lastRun: Run = { line: to.line, fromM: to.forward ? 0 : lines[to.line].lengthM, toM: to.alongM }
      return {
        way: way ?? null,
        isOpen: way === undefined && isFree(firstRun) && isFree(lastRun),
        lastRun,
        entry: enteredAt(to.line, to.forward),
        // The end where the line before the last one is left, and the price at the entry.
        last: exit,
        cost: Infinity,
      }
    })
    const open = found.filter(target => target.isOpen)
    if (open.length === 0) return found.map(({ way }) => way)

    // The line the way starts on is not flown again as a whole, and a taken one not at all.
    const isClosed = new Uint8Array(count)
    isClosed[from.line] = 1
    for (const run of taken) if (Math.abs(run.toM - run.fromM) > SHARED_TOLERANCE_M) isClosed[run.line] = 1
    let entriesLeft = isClosed.reduce((sum, closed) => sum + (closed ? 0 : 2), 0)

    // Dijkstra over whole lines. `cost[end]` is the price of standing at `end` after
    // flying its line, `cameFrom` the end where the line before was left.
    const cost = new Float64Array(2 * count).fill(Infinity)
    const cameFrom = new Int32Array(2 * count).fill(-1)
    // The same for standing at an end before flying the line: the cheapest jump so far.
    const entryCost = new Float64Array(2 * count).fill(Infinity)
    const enteredFrom = new Int32Array(2 * count).fill(-1)
    const isEntered = new Uint8Array(2 * count)
    /** The order in which the ends were left; of two equal jumps the one from the earlier end counts. */
    const rank = new Int32Array(2 * count)
    let ranks = 0
    const steps = minHeap(isBefore)

    /** Stand at `end` with its line flown: offer the jump to every target, and look around for other lines. */
    const leave = (end: number, endCost: number) => {
      cost[end] = endCost
      rank[end] = ranks++
      for (const target of open) {
        const atEntry = endCost + jumpM(end, target.entry)
        const isTie = atEntry === target.cost && target.last !== exit && end < target.last
        if (atEntry < target.cost || isTie) { target.cost = atEntry; target.last = end }
      }
      steps.push({ cost: endCost, kind: 'look', at: end, circle: 0 })
    }

    /** Offer the jumps from `end` to the lines in one more circle around it. */
    const look = (end: number, circle: number) => {
      const radiusM = FIRST_RADIUS_M * RADIUS_GROWTH ** circle
      const doneM = circle === 0 ? -1 : FIRST_RADIUS_M * RADIUS_GROWTH ** (circle - 1)
      visitNear(ends[end], radiusM, entry => {
        if (++jumps > maxJumps) throw new TooManyJumps()
        if (isEntered[entry] || isClosed[entry >> 1]) return
        const lengthM = jumpM(end, entry)
        if (lengthM <= doneM || lengthM > radiusM) return
        const viaHere = cost[end] + lengthM
        const isTie = viaHere === entryCost[entry] && rank[end] < rank[enteredFrom[entry]]
        if (viaHere < entryCost[entry] || isTie) {
          entryCost[entry] = viaHere
          enteredFrom[entry] = end
          steps.push({ cost: viaHere, kind: 'enter', at: entry, from: end })
        }
      })
      steps.push({ cost: cost[end] + radiusM, kind: 'look', at: end, circle: circle + 1 })
    }

    leave(exit, costOf(firstRun))
    for (let step = steps.pop(); step; step = steps.pop()) {
      const settled = step.cost
      if (settled > maxCost || open.every(target => target.cost < settled)) break
      if (step.kind === 'leave') {
        leave(step.at, step.cost)
      } else if (step.kind === 'look') {
        if (entriesLeft > 0) look(step.at, step.circle)
      } else if (!isEntered[step.at] && enteredFrom[step.at] === step.from) {
        isEntered[step.at] = 1
        entriesLeft--
        const end = otherEnd(step.at)
        cameFrom[end] = step.from
        steps.push({ cost: step.cost + wholeCost[end], kind: 'leave', at: end })
      }
    }

    /** The way to a target from the prices found, or null when it turns back on itself. */
    const trace = ({ lastRun, entry, last, cost: atEntry }: (typeof found)[number]): Way | null => {
      if (atEntry > maxCost) return null
      const left: number[] = []
      for (let end = last; end !== exit; end = cameFrom[end]) left.push(end)
      left.reverse()
      const runs = [firstRun, ...left.map(wholeRun), lastRun]
      // Turning round on a line and flying it back is not a way of one leg.
      if (turnsBack(runs)) return null
      const drawnM = runs.reduce((sum, run) => sum + Math.abs(run.toM - run.fromM), 0)
      let undrawnM = 0
      let at = exit
      for (const end of left) { undrawnM += jumpM(at, otherEnd(end)); at = end }
      undrawnM += jumpM(at, entry)
      return { runs, drawnM, undrawnM, cost: undrawnM + runs.reduce((sum, run) => sum + costOf(run), 0) }
    }
    return found.map(target => (target.isOpen ? trace(target) : target.way))
  }
}
