import { LAYERS, type Layer } from './classes.ts'
import { combine } from './combine.ts'
import { nearestOnLine } from './course/line.ts'
import type { Line } from './course/types.ts'
import type { LngLat, Network } from './network.ts'
import { routeAlong, straightLeg, type Leg } from './routeAlong.ts'

/** One way to fly a leg. `detour` is its length against the straight line, 1 or more. */
export interface LegOption extends Leg { along: Layer | 'mix' | 'straight'; lengthM: number; detour: number }

/** Longer than this against the straight line is no longer a leg between the two points. */
const MAX_DETOUR = 2.2
/** At least this part of the leg has to follow something. */
const MIN_FOLLOWED = 0.6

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

/** Length of a line on the sphere in metres. */
export function distanceM(points: readonly LngLat[]): number {
  const rad = Math.PI / 180
  let sum = 0
  for (let i = 1; i < points.length; i += 1) {
    const [aLng, aLat] = points[i - 1], [bLng, bLat] = points[i]
    const h = Math.sin(((bLat - aLat) * rad) / 2) ** 2
      + Math.cos(aLat * rad) * Math.cos(bLat * rad) * Math.sin(((bLng - aLng) * rad) / 2) ** 2
    sum += 2 * 6_371_008.8 * Math.asin(Math.sqrt(h))
  }
  return sum
}

/** The length of a leg in metres, and that length against the straight line (1 when both ends are one place). */
export function measureLeg(points: readonly LngLat[]): { points: readonly LngLat[]; lengthM: number; detour: number } {
  const lengthM = distanceM(points), direct = points.length > 1 ? distanceM([points[0], points[points.length - 1]]) : 0
  return { points, lengthM, detour: direct ? lengthM / direct : 1 }
}

const optionOf = (along: LegOption['along'], leg: Leg): LegOption => ({ ...leg, ...measureLeg(leg.points), points: leg.points, along })

/**
 * The way along one layer, or along a combination of them, from one point to the next. null
 * when nothing leads there, or only with a long detour or mostly beside the lines.
 */
export function wayAlong(networks: Partial<Record<Layer, Network>>, along: Layer | 'mix', from: LngLat, to: LngLat): LegOption | null {
  const network = along === 'mix' ? combine(networks, from, to, MIX_MARGIN_KM) : networks[along]
  const leg = network && routeAlong(network, along, from, to)
  if (!leg) return null
  const option = optionOf(along, leg)
  return option.detour <= MAX_DETOUR && 1 - option.gapM / option.lengthM >= MIN_FOLLOWED ? option : null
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
