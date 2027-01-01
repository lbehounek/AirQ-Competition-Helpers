import type { Along } from './course/types.ts'
import type { LegOption } from './legOptions.ts'

/** How interesting it is to follow each thing; roads are the usual case, water the nicest. */
const APPEAL: Record<LegOption['along'], number> = { water: 3, mix: 2.7, rail: 2.6, power: 2, road: 1.4, lane: 0.9, straight: -1 }

/**
 * A varied course: for every leg the option that is most interesting to follow, less for a
 * detour, for a part that follows nothing, and for the same thing as on the leg before.
 * null for a leg without any option; `legOptions` always gives the straight one at least.
 *
 * `kept` says what the legs go along that are to stay as they are, null for the others. They
 * get no way either, but their neighbours do not repeat them.
 */
export function suggest(legs: ReadonlyArray<readonly LegOption[]>, kept: ReadonlyArray<Along | null> = []): (LegOption | null)[] {
  let before: Along | null = null
  return legs.map((options, i) => {
    if (kept[i]) {
      before = kept[i]
      return null
    }
    const after = kept[i + 1] ?? null
    const score = (option: LegOption) => APPEAL[option.along]
      - (option.detour - 1) * 2.5 - (option.gapM / Math.max(option.lengthM, 1)) * 4 - (option.along === before || option.along === after ? 0.8 : 0)
    const best = options.reduce<LegOption | null>((a, b) => (a && score(a) >= score(b) ? a : b), null)
    before = best?.along ?? null
    return best
  })
}
