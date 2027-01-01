import type { DrawnLeg } from './types.ts'

/** The credit printed with every line taken from OpenStreetMap, which is under the ODbL. */
export const OSM_CREDIT = '© OpenStreetMap contributors'

/** The credit a leg has to be printed with, null for none. A track of a file brings its own, if any. */
export function creditOf(leg: DrawnLeg): string | null {
  if (leg.along === 'straight') return null
  if (leg.along !== 'own') return OSM_CREDIT
  return ('source' in leg && leg.source) || null
}
