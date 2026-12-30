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

/** Every usable way from one point to the next, the straight one first. */
export function legOptions(networks: Partial<Record<Layer, Network>>, from: LngLat, to: LngLat): LegOption[] {
  const direct = distanceM([from, to])
  const option = (along: LegOption['along'], leg: Leg): LegOption => {
    const lengthM = distanceM(leg.points)
    return { ...leg, along, lengthM, detour: direct ? lengthM / direct : 1 }
  }
  const followed = LAYERS.flatMap((layer) => {
    const network = networks[layer]
    const leg = network && routeAlong(network, layer, from, to)
    return leg ? [option(layer, leg)] : []
  })
  const mixed = routeAlong(combine(networks, from, to, MIX_MARGIN_KM), 'mix', from, to)
  if (mixed) followed.push(option('mix', mixed))
  const usable = followed.filter((leg) => leg.detour <= MAX_DETOUR && 1 - leg.gapM / leg.lengthM >= MIN_FOLLOWED)
  // Often the best combination is one of the lines alone; the same leg is not offered twice.
  const distinct = usable.filter((leg) => leg.along !== 'mix' || !usable.some((other) => other !== leg && Math.abs(other.lengthM - leg.lengthM) < 0.01 * leg.lengthM))
  return [option('straight', straightLeg(from, to)), ...distinct]
}
