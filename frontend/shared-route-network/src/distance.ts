import type { LngLat } from './network.ts'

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
