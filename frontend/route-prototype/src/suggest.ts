import type { LegOption } from '@airq/shared-route-network'

/** How interesting it is to follow each thing; roads are the usual case, water the nicest. */
const APPEAL: Record<LegOption['along'], number> = { water: 3, mix: 2.7, rail: 2.6, power: 2, road: 1.4, track: 0.9, straight: -1 }

/**
 * A varied course: for every leg the most interesting thing to follow, less for a detour,
 * for a part that follows nothing, and for the same thing as on the leg before.
 */
export function suggest(legs: ReadonlyArray<readonly LegOption[]>): LegOption['along'][] {
  let before: LegOption['along'] | null = null
  return legs.map((options) => {
    const score = (option: LegOption) => APPEAL[option.along]
      - (option.detour - 1) * 2.5 - (option.gapM / Math.max(option.lengthM, 1)) * 4 - (option.along === before ? 0.8 : 0)
    const best = options.reduce((a, b) => (score(b) > score(a) ? b : a))
    before = best.along
    return best.along
  })
}
