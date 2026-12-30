// The rule "a rejected photo holds no letter" and what follows from it.
// Regressions of the review of 2026-12-29: UX-N03 (a rejected photo stayed in the
// answer sheet and blocked its letter) and LMC-05 (the same after a comparison).

import { describe, it, expect } from 'vitest'
import { applyPhotoFlag, assignLabel, heldLabel, labelHolders } from '../src/photoLabels/photoLabels'
import type { PhotoMarker } from '../src/types/markers'

const NOW = '2026-12-29T10:00:00.000Z'
const BEFORE = '2026-01-01T00:00:00.000Z'

/** A photo marker; `id` doubles as the photo id. */
const pm = (id: string, over: Partial<PhotoMarker> = {}): PhotoMarker =>
  ({ id, photoId: id, lng: 14, lat: 50, name: `${id}.jpg`, ...over })

describe('labelHolders', () => {
  it('UX-N03 2026-12-29: leaves out a letter stored by a rejected photo', () => {
    const holders = labelHolders([pm('a', { flag: 'reject', label: 'A' }), pm('b', { label: 'B' })])
    expect([...holders.keys()]).toEqual(['B'])
  })

  it('gives the letter to the photo in use even when a rejected one stores it too', () => {
    // The rejected one comes last: a plain "last one wins" map would pick it.
    const holders = labelHolders([pm('used', { flag: 'pick-track', label: 'A' }), pm('old', { flag: 'reject', label: 'A' })])
    expect(holders.get('A')!.id).toBe('used')
  })
})

describe('applyPhotoFlag', () => {
  it('UX-N03 2026-12-29: rejecting releases the letter and stamps the change', () => {
    const other = pm('b', { label: 'B' })
    const [a, b] = applyPhotoFlag([pm('a', { flag: 'pick-track', label: 'A', labelUpdatedAt: BEFORE }), other], 'a', 'reject', NOW)
    expect(a).toEqual(pm('a', { flag: 'reject', labelUpdatedAt: NOW }))
    expect('label' in a).toBe(false)
    expect(b).toBe(other)
  })

  it('does not stamp a photo that had no letter, nor a change between categories', () => {
    expect(applyPhotoFlag([pm('a')], 'a', 'reject', NOW)[0]).toEqual(pm('a', { flag: 'reject' }))
    const kept = applyPhotoFlag([pm('a', { flag: 'pick-track', label: 'A', labelUpdatedAt: BEFORE })], 'a', 'pick-turning', NOW)[0]
    expect(kept).toEqual(pm('a', { flag: 'pick-turning', label: 'A', labelUpdatedAt: BEFORE }))
  })

  it('reject and back: the letter does not return', () => {
    const rejected = applyPhotoFlag([pm('a', { label: 'A' })], 'a', 'reject', NOW)
    const back = applyPhotoFlag(rejected, 'a', 'pick-track', NOW)[0]
    expect(back.flag).toBe('pick-track')
    expect(back.label).toBeUndefined()
  })

  it.each(['pick-track', 'pick-turning', null] as const)(
    'un-rejecting (%s) a photo of an old session makes no duplicate letter',
    (flag) => {
      const old = pm('old', { flag: 'reject', label: 'A' })
      const next = applyPhotoFlag([old, pm('b', { label: 'A' })], 'old', flag, NOW)
      expect(next.filter(m => heldLabel(m) === 'A').map(m => m.id)).toEqual(['b'])
      // Nobody else holds it: then the letter stored in the session is kept.
      const alone = applyPhotoFlag([old], 'old', flag, NOW)[0]
      expect(alone).toMatchObject({ label: 'A', labelUpdatedAt: NOW })
      expect('flag' in alone).toBe(flag !== null)
    },
  )
})

describe('assignLabel', () => {
  it('UX-N03 2026-12-29: a letter stored by a rejected photo is free', () => {
    const next = assignLabel([pm('old', { flag: 'reject', label: 'A' }), pm('b')], 'b', 'A', NOW)
    expect(next[1]).toMatchObject({ label: 'A', labelUpdatedAt: NOW })
  })

  it('changes nothing for a taken letter, a rejected photo or an unknown marker', () => {
    const markers = [pm('a', { label: 'A' }), pm('b'), pm('r', { flag: 'reject' })]
    expect(assignLabel(markers, 'b', 'A', NOW)).toBe(markers)
    expect(assignLabel(markers, 'r', 'B', NOW)).toBe(markers)
    expect(assignLabel(markers, 'gone', 'B', NOW)).toBe(markers)
  })
})
