import type { GeoJSON } from 'geojson'

/**
 * A short checksum of a stored course, to tell whether a drawing belongs to it. The same
 * after the course was saved and read again, because that keeps the order of its fields.
 *
 * Not a cryptographic one, on purpose: the browser gives those only asynchronously and only
 * on secure origins, and nobody gains anything by forging this one. It has 53 bits (cyrb53,
 * two 32-bit multiplicative hashes mixed), far more than the handful of courses it tells apart.
 */
export function courseChecksum(course: GeoJSON): string {
  const text = JSON.stringify(course)
  let a = 0xdeadbeef, b = 0x41c6ce57
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 2_654_435_761)
    b = Math.imul(b ^ code, 1_597_334_677)
  }
  a = Math.imul(a ^ (a >>> 16), 2_246_822_507) ^ Math.imul(b ^ (b >>> 13), 3_266_489_909)
  b = Math.imul(b ^ (b >>> 16), 2_246_822_507) ^ Math.imul(a ^ (a >>> 13), 3_266_489_909)
  return ((b >>> 0) % 2 ** 21 * 2 ** 32 + (a >>> 0)).toString(16).padStart(14, '0')
}
