import type { LngLat } from '@airq/shared-route-network'

/**
 * The distance between two places on the WGS 84 ellipsoid in metres, by Vincenty's inverse
 * formula (Survey Review 1975). It knows nothing of any map projection, which is what makes
 * it a witness for the sheet: a side of the sheet must be as long on the Earth as on the paper.
 */
export function distanceM([lng1, lat1]: LngLat, [lng2, lat2]: LngLat): number {
  const a = 6_378_137, f = 1 / 298.257223563, b = a * (1 - f), rad = Math.PI / 180
  const U1 = Math.atan((1 - f) * Math.tan(lat1 * rad)), U2 = Math.atan((1 - f) * Math.tan(lat2 * rad)), L = (lng2 - lng1) * rad
  let lambda = L, sigma = 0, sinSigma = 0, cosSigma = 0, cosSqAlpha = 0, cos2SigmaM = 0
  for (let round = 0; round < 100; round += 1) {
    const sinL = Math.sin(lambda), cosL = Math.cos(lambda)
    sinSigma = Math.hypot(Math.cos(U2) * sinL, Math.cos(U1) * Math.sin(U2) - Math.sin(U1) * Math.cos(U2) * cosL)
    cosSigma = Math.sin(U1) * Math.sin(U2) + Math.cos(U1) * Math.cos(U2) * cosL
    sigma = Math.atan2(sinSigma, cosSigma)
    const sinAlpha = (Math.cos(U1) * Math.cos(U2) * sinL) / sinSigma
    cosSqAlpha = 1 - sinAlpha ** 2
    cos2SigmaM = cosSigma - (2 * Math.sin(U1) * Math.sin(U2)) / cosSqAlpha
    const C = (f / 16) * cosSqAlpha * (4 + f * (4 - 3 * cosSqAlpha)), before = lambda
    lambda = L + (1 - C) * f * sinAlpha * (sigma + C * sinSigma * (cos2SigmaM + C * cosSigma * (-1 + 2 * cos2SigmaM ** 2)))
    if (Math.abs(lambda - before) < 1e-12) break
  }
  const uSq = (cosSqAlpha * (a * a - b * b)) / (b * b)
  const A = 1 + (uSq / 16384) * (4096 + uSq * (-768 + uSq * (320 - 175 * uSq))), B = (uSq / 1024) * (256 + uSq * (-128 + uSq * (74 - 47 * uSq)))
  const deltaSigma = B * sinSigma * (cos2SigmaM + (B / 4) * (cosSigma * (-1 + 2 * cos2SigmaM ** 2) - (B / 6) * cos2SigmaM * (-3 + 4 * sinSigma ** 2) * (-3 + 4 * cos2SigmaM ** 2)))
  return b * A * (sigma - deltaSigma)
}
