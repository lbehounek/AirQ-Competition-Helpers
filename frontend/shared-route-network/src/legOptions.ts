import { LAYERS, MIX_PARTS, type Layer } from './classes.ts'
import { combine } from './combine.ts'
import { ON_LINE_M } from './nearLines.ts'
import { comesBackAt } from './shape.ts'
import { nearestOnLine } from './course/line.ts'
import type { Line } from './course/types.ts'
import { distanceM } from './distance.ts'
import type { LngLat, Network } from './network.ts'
import { findWay, isEastOf, straightLeg, type FoundLeg, type Leg } from './routeAlong.ts'

/** One way to fly a leg. `detour` is its length against the straight line, 1 or more. */
export interface LegOption extends Leg { along: Layer | 'mix' | 'straight'; lengthM: number; detour: number }

/**
 * Longer than this against the straight line is no longer a leg between the two points.
 * Power lines 1.5: of the ways longer than that, 10 of 22 ran past an end or backwards for
 * over a kilometre, of the shorter ones 5 of 88, and only 9 of 300 honest walks along one
 * line were longer. The others keep 2.2: a meander, a mountain road or a railway up a valley
 * is often the only line there (47 of 300 honest river walks, 35 railway and 7 road walks
 * are above 1.5).
 */
const MAX_DETOUR: Record<Layer | 'mix', number> = { road: 2.2, lane: 2.2, rail: 2.2, water: 2.2, power: 1.5, mix: 2.2 }
/**
 * A way along rivers and canals may be this much longer than the straight line while it turns at no fork
 * by more than GENTLE_TURN_DEG. The Dyje from Vranov to Znojmo, the only line in its valley,
 * is 2.30 times the straight line (review of 2027-01-01).
 *
 * The turn tells a river from two rivers joined over their confluence, where the way runs
 * down the one and up the other. Of the ways between random points on rivers that are 2.2 to 3
 * times the straight line, two thirds turn by more than 100 degrees at a fork. Measured on
 * 300 honest walks along one river of 5, 20 and 50 km: with 2.2 for all, 11, 16 and 44 were
 * not offered; with this rule 5, 6 and 30 (with 3 for all: 4, 5 and 30, the rest come back
 * beside themselves). Of 804 ways between random points it lets in 31 more, 3 for all 88.
 */
const MAX_DETOUR_OF_A_RIVER = 3
const GENTLE_TURN_DEG = 100

/** The classes of water that are a river to this rule: river and canal, not a stream. */
const RIVER_KINDS = [0, 1]

/**
 * How much longer than the straight line a found way may be. The more generous limit is for
 * rivers and canals alone: with streams in it, 26 of 36 ways that only this rule let in ran
 * down one brook and up another (second review of 2027-01-01).
 */
const maxDetour = (along: Layer | 'mix', { turnDeg, kinds }: FoundLeg): number =>
  (along === 'water' && turnDeg <= GENTLE_TURN_DEG && kinds.every((kind) => RIVER_KINDS.includes(kind)) ? MAX_DETOUR_OF_A_RIVER : MAX_DETOUR[along])

/**
 * When a way turns back and is not offered. Measured on 300 honest walks along one line per
 * layer and on 461 road legs of the audit (2027-01-01):
 * - roads and lanes: a sharp turn is what a road does (hairpins of I/16, acute junctions), so
 *   forks are not judged. Coming back within 40 m after 300 m of way refused 10 honest road
 *   legs (hairpins, interchanges), after 1000 m none.
 * - railways, rivers, power lines and combinations: the cheapest way turned by more than 120
 *   degrees at a fork on 9, 3 and 2 of the 300 walks. After the second search, without such
 *   turns, 4, 12 and 9 walks were not offered: as many as are too long or have no way at all.
 */
interface TurnLimits {
  /** A change of heading by more than this many degrees at a fork is a turn back; null: forks are not looked at. */
  readonly turnDeg: number | null
  /** The way has come back when it is within CLOSE_M of a place it left more than this many metres of way earlier. */
  readonly apartM: number
}
const TURN_BACK: Record<Layer | 'mix', TurnLimits> = {
  road: { turnDeg: null, apartM: 1000 }, lane: { turnDeg: null, apartM: 1000 },
  rail: { turnDeg: 120, apartM: 300 }, water: { turnDeg: 120, apartM: 300 }, power: { turnDeg: 120, apartM: 300 }, mix: { turnDeg: 120, apartM: 300 },
}
/** Two tracks of a railway, two carriageways, a line into a substation and the one out of it are nearer to each other than this. */
const CLOSE_M = 40

/** Whether a found way takes a fork with a sharper turn than its kind of line allows. */
const turnsAtFork = (along: Layer | 'mix', { turnDeg }: FoundLeg): boolean => turnDeg > (TURN_BACK[along].turnDeg ?? Infinity)

/** Whether a found way turns back: at a fork, or by coming back beside itself. */
const turnsBack = (along: Layer | 'mix', found: FoundLeg): boolean =>
  turnsAtFork(along, found) || comesBackAt(found.points, CLOSE_M, TURN_BACK[along].apartM) !== null

/** Room around the leg for a combined way, which changes lines and goes around less. */
const MIX_MARGIN_KM = 6

/** Two ways are the same leg when their lengths differ by less than this part. */
const SAME_LENGTH = 0.01
/** ... and at most this part of the one lies farther than `BESIDE_M` from the other. */
const ELSEWHERE = 0.05
/** Across a valley with a road on each bank, or between two tracks of one railway. */
const BESIDE_M = 100
/** How far apart the places are at which two ways are compared. */
const SAMPLE_M = 250

/** The length of a leg in metres, and that length against the straight line (1 when both ends are one place). */
export function measureLeg(points: readonly LngLat[]): { points: readonly LngLat[]; lengthM: number; detour: number } {
  const lengthM = distanceM(points), direct = points.length > 1 ? distanceM([points[0], points[points.length - 1]]) : 0
  return { points, lengthM, detour: direct ? lengthM / direct : 1 }
}

const optionOf = (along: LegOption['along'], leg: Leg): LegOption => ({ ...leg, ...measureLeg(leg.points), points: leg.points, along })

/** Whether a place lies on a line a combined way can use, so that combining is worth the work. */
const isOnMixLine = (networks: Partial<Record<Layer, Network>>, place: LngLat): boolean =>
  MIX_PARTS.some(({ layer, kinds }) => {
    const network = networks[layer]
    return network?.nearest(place, ON_LINE_M, 24).some(({ edge }) => kinds.includes(network.edges[edge].kind)) ?? false
  })

/**
 * The way along one layer, or along a combination of them, from one point to the next. null
 * when one of the points does not lie on such a line, when nothing leads from the one to
 * the other, or only with a long detour or by turning back.
 */
export function wayAlong(networks: Partial<Record<Layer, Network>>, along: Layer | 'mix', from: LngLat, to: LngLat): LegOption | null {
  // One answer for a leg and for the leg turned round: all of it is worked out from the western
  // point, as the search itself is (`findWay`), and the line is turned round at the end. The
  // check for a way that comes back looks at places every 25 m from its first point, so it too
  // said yes one way round and no the other.
  if (isEastOf(from, to)) {
    const way = wayAlong(networks, along, to, from)
    return way && { ...way, points: [...way.points].reverse() }
  }
  // Combining costs more than the search, and most points lie on nothing at all.
  if (along === 'mix' && !(isOnMixLine(networks, from) && isOnMixLine(networks, to))) return null
  const network = along === 'mix' ? combine(networks, from, to, MIX_MARGIN_KM) : networks[along]
  if (!network) return null
  let found = findWay(network, along, from, to)
  // The cheapest way turns back at a fork: often one that does not is only a little longer.
  if (found && turnsAtFork(along, found)) found = findWay(network, along, from, to, { maxTurnDeg: TURN_BACK[along].turnDeg })
  if (!found) return null
  const option = optionOf(along, { points: found.points })
  return option.detour <= maxDetour(along, found) && !turnsBack(along, found) ? option : null
}

/** How much of the length of `points`, from 0 to 1, lies farther than `BESIDE_M` from `line`. */
function partElsewhere(points: readonly LngLat[], line: Line): number {
  let all = 0, elsewhere = 0
  for (let i = 1; i < points.length; i += 1) {
    const [fromLng, fromLat] = points[i - 1], [toLng, toLat] = points[i], lengthM = distanceM([points[i - 1], points[i]])
    // A long straight piece can leave the other line between its ends, so it is looked at in parts.
    const parts = Math.ceil(lengthM / SAMPLE_M)
    for (let part = 0.5; part < parts; part += 1) {
      const at: LngLat = [fromLng + (toLng - fromLng) * part / parts, fromLat + (toLat - fromLat) * part / parts]
      if (nearestOnLine(line, at).distanceM > BESIDE_M) elsewhere += lengthM / parts
    }
    all += lengthM
  }
  return all ? elsewhere / all : 0
}

/** Whether two ways lead through the same places. The same length says only that they may. */
function isSameWay(a: LegOption, b: LegOption): boolean {
  const [first, second, ...others] = b.points
  return Math.abs(a.lengthM - b.lengthM) < SAME_LENGTH * a.lengthM && partElsewhere(a.points, [first, second, ...others]) <= ELSEWHERE
}

/**
 * The straight leg and every usable way that is an option of its own. Often the best
 * combination is one of the lines alone; the same leg is not offered twice. So a leg that
 * already goes along `mix` has to be searched with `wayAlong`, not looked up here.
 */
export function offeredWays(usable: readonly LegOption[], from: LngLat, to: LngLat): LegOption[] {
  const distinct = usable.filter((leg) => leg.along !== 'mix' || !usable.some((other) => other !== leg && isSameWay(leg, other)))
  return [optionOf('straight', straightLeg(from, to)), ...distinct]
}

/** What a way can be searched along, the combination last. */
export const SEARCHED: ReadonlyArray<Layer | 'mix'> = [...LAYERS, 'mix']

/** Every usable way from one point to the next, the straight one first. */
export const legOptions = (networks: Partial<Record<Layer, Network>>, from: LngLat, to: LngLat): LegOption[] =>
  offeredWays(SEARCHED.flatMap((along) => wayAlong(networks, along, from, to) ?? []), from, to)
