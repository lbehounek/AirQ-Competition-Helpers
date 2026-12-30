import { LAYERS, type Layer } from './classes.ts'
import { combine } from './combine.ts'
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

/** Every usable way from one point to the next, the straight one first. */
export function legOptions(networks: Partial<Record<Layer, Network>>, from: LngLat, to: LngLat): LegOption[] {
  const usable = ([...LAYERS, 'mix'] as const).flatMap((along) => wayAlong(networks, along, from, to) ?? [])
  // Often the best combination is one of the lines alone; the same leg is not offered twice.
  // So a leg that already goes along `mix` has to be searched with `wayAlong`, not looked up here.
  const distinct = usable.filter((leg) => leg.along !== 'mix' || !usable.some((other) => other !== leg && Math.abs(other.lengthM - leg.lengthM) < 0.01 * leg.lengthM))
  return [optionOf('straight', straightLeg(from, to)), ...distinct]
}
