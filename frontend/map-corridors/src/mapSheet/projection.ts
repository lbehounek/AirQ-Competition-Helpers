import type { LngLat } from '@airq/shared-route-network'

// The projection the sheet is a rectangle in: Lambert's conformal conic with the standard
// parallels 49° and 51° N, as printed Czech aeronautical charts have it, and with its straight
// meridian through the middle of the sheet itself. So the sheet stands upright on the map of
// the screen, north is up in the middle of the page, and only its sides lean towards each
// other (0.3° each on an A4 at 1 : 200 000), as the meridians do. With the meridian of the
// chart, 15° E, the whole sheet stood turned by 0.7° at Slaný, which looked like a fault; the
// scale is the same either way, because it depends on the latitude alone. The formulas are those of J. P. Snyder, Map Projections: A Working
// Manual (USGS 1987), pages 107-109, for the ellipsoid; a sphere would be 0.2 % off.

/** An ellipsoid and the cone laid on it. Angles in degrees. */
export interface ConicDefinition {
  /** Semi-major axis in metres. */
  a: number
  /** Inverse flattening. */
  rf: number
  parallel1: number
  parallel2: number
  /** Where x = 0 and y = 0. */
  originLat: number
  originLng: number
}

/** The projection of the Czech chart, on WGS 84. */
export const CZECH_CHART: ConicDefinition = { a: 6_378_137, rf: 298.257223563, parallel1: 49, parallel2: 51, originLat: 50, originLng: 15 }

const RAD = Math.PI / 180

/** A conformal conic projection: metres east and north of its origin, and back. */
export interface Conic {
  forward: (at: LngLat) => [x: number, y: number]
  inverse: (x: number, y: number) => LngLat
  /** How much longer than in nature a short line at this latitude is drawn; 1 on the standard parallels. */
  scaleAt: (lat: number) => number
}

/** The projection `definition` describes. */
export function conic({ a, rf, parallel1, parallel2, originLat, originLng }: ConicDefinition): Conic {
  const f = 1 / rf, e = Math.sqrt(f * (2 - f))
  const m = (lat: number) => Math.cos(lat * RAD) / Math.sqrt(1 - (e * Math.sin(lat * RAD)) ** 2)
  const t = (lat: number) => {
    const sin = Math.sin(lat * RAD)
    return Math.tan(Math.PI / 4 - (lat * RAD) / 2) / ((1 - e * sin) / (1 + e * sin)) ** (e / 2)
  }
  // One standard parallel makes the cone touch the ellipsoid there.
  const n = parallel1 === parallel2 ? Math.sin(parallel1 * RAD) : Math.log(m(parallel1) / m(parallel2)) / Math.log(t(parallel1) / t(parallel2))
  const F = m(parallel1) / (n * t(parallel1) ** n)
  const radius = (lat: number) => a * F * t(lat) ** n
  const radius0 = radius(originLat)
  return {
    forward: ([lng, lat]) => {
      const rho = radius(lat), theta = n * (lng - originLng) * RAD
      return [rho * Math.sin(theta), radius0 - rho * Math.cos(theta)]
    },
    inverse: (x, y) => {
      // North of the equator n is positive; the sign keeps the formula right for a cone of the south.
      const rho = Math.sign(n) * Math.hypot(x, radius0 - y), theta = Math.atan2(Math.sign(n) * x, Math.sign(n) * (radius0 - y))
      const ts = (rho / (a * F)) ** (1 / n)
      // The latitude is in its own formula; from the sphere's it settles in four rounds to a hundredth of a millimetre.
      let phi = Math.PI / 2 - 2 * Math.atan(ts)
      for (let round = 0; round < 6; round += 1) {
        const sin = Math.sin(phi)
        phi = Math.PI / 2 - 2 * Math.atan(ts * ((1 - e * sin) / (1 + e * sin)) ** (e / 2))
      }
      return [originLng + theta / n / RAD, phi / RAD]
    },
    scaleAt: (lat) => (radius(lat) * n) / (a * m(lat)),
  }
}

/** The projection of the chart itself, with its meridian at 15° E. */
export const CHART = conic(CZECH_CHART)

let last: { lng: number; chart: Conic } | null = null

/**
 * The projection a sheet with its middle on the meridian `lng` is laid out in. The last one
 * is kept: a sheet is asked about many times between two moves.
 */
export function chartAt(lng: number): Conic {
  if (last?.lng !== lng) last = { lng, chart: conic({ ...CZECH_CHART, originLng: lng }) }
  return last.chart
}
