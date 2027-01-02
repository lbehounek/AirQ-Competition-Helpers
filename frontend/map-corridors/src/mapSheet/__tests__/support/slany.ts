import type { LngLat } from '@airq/shared-route-network'
import type { MapSheet } from '../../types'
import type { NamedPlace } from '../../onSheet'

/** A course of ten points around Slaný, 36 km from west to east and 26 km from south to north: what a setter lays on one A4. */
const PLACES: readonly LngLat[] = [
  [14.0886, 50.2167], [13.93, 50.285], [13.80, 50.33], [13.78, 50.22], [13.86, 50.13],
  [14.02, 50.105], [14.16, 50.13], [14.28, 50.20], [14.27, 50.30], [14.13, 50.26],
]
const nameOf = (i: number) => (i === 0 ? 'SP' : i === PLACES.length - 1 ? 'FP' : `TP ${i}`)
export const SLANY_COURSE: readonly NamedPlace[] = PLACES.map((at, i) => ({ id: `p${i}`, name: nameOf(i), at }))
/** Its legs as straight lines. */
export const SLANY_LEGS: readonly LngLat[][] = PLACES.slice(1).map((at, i) => [PLACES[i], at])

/** An A4 on its side at 1 : 200 000 over Slaný, with a band of 2 NM. */
export const SLANY_SHEET: MapSheet = { lng: 14.03, lat: 50.22, paper: 'a4', orientation: 'landscape', scale: 200_000, marginNm: 2 }
