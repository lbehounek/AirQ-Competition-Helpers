import { describe, it, expect } from 'vitest'
import { resolveVariantFlags } from '../photoVariants/resolveVariantFlags'
import type { PhotoMarker } from '../types/markers'

// Phase 12 (photo variants) — the compare modal's "pick a winner" reducer.
// This is the feature's headline correctness property: exactly the winner
// becomes 'pick', exactly the losers become 'reject', everyone else is left
// alone. The letters follow: a loser holds none, and the winner takes over a
// single released one.

const NOW = '2026-12-29T10:00:00.000Z'

function pm(over: Partial<PhotoMarker>): PhotoMarker {
  return { id: 'pm', lng: 14, lat: 50, name: 'x.jpg', ...over } as PhotoMarker
}

describe('resolveVariantFlags', () => {
  it('promotes a previously-uncategorized winner to pick-track and demotes losers to reject', () => {
    const markers = [
      pm({ id: 'a', photoId: 'a' }),
      pm({ id: 'b', photoId: 'b' }),
      pm({ id: 'c', photoId: 'c' }),
    ]
    const out = resolveVariantFlags(markers, 'b', ['a', 'c'], NOW)
    expect(out.find(m => m.id === 'b')!.flag).toBe('pick-track')
    expect(out.find(m => m.id === 'a')!.flag).toBe('reject')
    expect(out.find(m => m.id === 'c')!.flag).toBe('reject')
  })

  it('preserves the winner\'s existing pick-turning category instead of forcing track', () => {
    const markers = [
      pm({ id: 'a', photoId: 'a', flag: 'pick-turning' }),
      pm({ id: 'b', photoId: 'b' }),
    ]
    const out = resolveVariantFlags(markers, 'a', ['b'], NOW)
    expect(out.find(m => m.id === 'a')!.flag).toBe('pick-turning')
    expect(out.find(m => m.id === 'b')!.flag).toBe('reject')
  })

  it('leaves markers outside the variant set untouched (same reference)', () => {
    const bystander = pm({ id: 'z', photoId: 'z', flag: 'pick-track', label: 'A' as never })
    const markers = [pm({ id: 'a', photoId: 'a' }), pm({ id: 'b', photoId: 'b' }), bystander]
    const out = resolveVariantFlags(markers, 'a', ['b'], NOW)
    // Identity-preserved: a bystander marker is returned by reference, not cloned.
    expect(out.find(m => m.id === 'z')).toBe(bystander)
  })

  /** id -> letter after the comparison, plus the ids whose letter was stamped now. */
  const letters = (markers: readonly PhotoMarker[]) => ({
    held: Object.fromEntries(markers.filter(m => m.label).map(m => [m.id, m.label])),
    stamped: markers.filter(m => m.labelUpdatedAt === NOW).map(m => m.id),
  })

  it('LMC-05 2026-12-29: a winner without a letter takes over the only released one', () => {
    const out = resolveVariantFlags([
      pm({ id: 'old', photoId: 'old', flag: 'pick-track', label: 'C' }),
      pm({ id: 'new', photoId: 'new' }),
      pm({ id: 'none', photoId: 'none' }),
    ], 'new', ['old', 'none'], NOW)
    expect(letters(out)).toEqual({ held: { new: 'C' }, stamped: ['old', 'new'] })
  })

  it('a winner with a letter keeps it, without a new stamp, and the losers release theirs', () => {
    const out = resolveVariantFlags([
      pm({ id: 'a', photoId: 'a', label: 'A', labelUpdatedAt: '2025-01-01T00:00:00Z' }),
      pm({ id: 'b', photoId: 'b', label: 'B', labelUpdatedAt: '2025-01-02T00:00:00Z' }),
    ], 'a', ['b'], NOW)
    expect(letters(out)).toEqual({ held: { a: 'A' }, stamped: ['b'] })
    expect(out[0].labelUpdatedAt).toBe('2025-01-01T00:00:00Z')
  })

  it('guesses nothing when two letters are released', () => {
    const out = resolveVariantFlags([
      pm({ id: 'a', photoId: 'a' }),
      pm({ id: 'b', photoId: 'b', label: 'B' }),
      pm({ id: 'c', photoId: 'c', label: 'C' }),
    ], 'a', ['b', 'c'], NOW)
    expect(letters(out).held).toEqual({})
  })

  it('does not take a letter that a photo outside the comparison holds as well', () => {
    const out = resolveVariantFlags([
      pm({ id: 'a', photoId: 'a' }),
      pm({ id: 'b', photoId: 'b', label: 'B' }),
      pm({ id: 'z', photoId: 'z', flag: 'pick-track', label: 'B' }),
    ], 'a', ['b'], NOW)
    expect(letters(out).held).toEqual({ z: 'B' })
  })

  it('ignores letters stored by photos rejected in an old session', () => {
    // Loser: its leftover letter was in no answer sheet, so it is not handed over.
    expect(letters(resolveVariantFlags([
      pm({ id: 'a', photoId: 'a' }),
      pm({ id: 'b', photoId: 'b', flag: 'reject', label: 'B' }),
    ], 'a', ['b'], NOW)).held).toEqual({})
    // Winner: its leftover does not count as "has a letter".
    expect(letters(resolveVariantFlags([
      pm({ id: 'a', photoId: 'a', flag: 'reject', label: 'A' }),
      pm({ id: 'b', photoId: 'b', label: 'B' }),
    ], 'a', ['b'], NOW)).held).toEqual({ a: 'B' })
  })

  it('handles the 2-variant case (one winner, one loser)', () => {
    const out = resolveVariantFlags([pm({ id: 'a', photoId: 'a' }), pm({ id: 'b', photoId: 'b' })], 'a', ['b'], NOW)
    expect(out.map(m => m.flag)).toEqual(['pick-track', 'reject'])
  })
})
