import { describe, it, expect } from 'vitest'
import {
  countTurningPicksToSort,
  orderBySet,
  partitionPicksByRouteTP,
  setBreakDividerIndex,
  resolveSetBreakName,
  listRouteTpOptions,
  type SetKey,
} from '../setSplit/partitionPicksBySet'
import type { PhotoMarker } from '../types/markers'
import { fixture, loadCourse } from './helpers/courseMatcher'
import type { RouteWaypoint } from '../corridors/matchPoints'

function pm(over: Partial<PhotoMarker>): PhotoMarker {
  return { id: 'pm', lng: 0, lat: 0, name: 'x.jpg', ...over } as PhotoMarker
}

// A straight west→east route on the equator: SP, TP1, TP2, TP3, FP at lng 0..4.
// A photo's longitude is its distance along the route, so set membership is easy
// to reason about: "Set 2 starts at TP2" → picks at lng >= 2 are set2.
const route = (): RouteWaypoint[] => [
  { name: 'SP', coord: [0, 0] },
  { name: 'TP1', coord: [1, 0] },
  { name: 'TP2', coord: [2, 0] },
  { name: 'TP3', coord: [3, 0] },
  { name: 'FP', coord: [4, 0] },
]

// Track picks spread along the route, plus a turning-point pick.
const picks = (): PhotoMarker[] => [
  pm({ id: 'a', photoId: 'pid-a', name: 'a.jpg', flag: 'pick-track', lng: 0.5, lat: 0 }),
  pm({ id: 'b', photoId: 'pid-b', name: 'tp1.jpg', flag: 'pick-turning', lng: 1.5, lat: 0 }),
  pm({ id: 'c', photoId: 'pid-c', name: 'c.jpg', flag: 'pick-track', lng: 2.5, lat: 0 }),
  pm({ id: 'd', photoId: 'pid-d', name: 'd.jpg', flag: 'pick-track', lng: 3.5, lat: 0 }),
]

describe('partitionPicksByRouteTP', () => {
  it('returns an empty map when there is no break', () => {
    expect(partitionPicksByRouteTP(picks(), route(), null).size).toBe(0)
    expect(partitionPicksByRouteTP(picks(), route(), undefined).size).toBe(0)
    expect(partitionPicksByRouteTP(picks(), route(), '').size).toBe(0)
  })

  it('splits track photos by route position — at/after the break TP → set2, before → set1', () => {
    const m = partitionPicksByRouteTP(picks(), route(), 'TP2')
    expect(Object.fromEntries(m)).toEqual({
      'pid-a': 'set1', // lng 0.5 — before TP2
      'pid-b': 'set1', // filed under TP1 — before TP2
      'pid-c': 'set2', // lng 2.5 — after TP2
      'pid-d': 'set2', // lng 3.5 — after TP2
    })
  })

  it('moving the break to TP3 shifts the cut (a pick before TP3 falls to set1)', () => {
    const m = partitionPicksByRouteTP(picks(), route(), 'TP3')
    expect(m.get('pid-c')).toBe('set1') // lng 2.5 — now before TP3
    expect(m.get('pid-d')).toBe('set2') // lng 3.5 — still after
  })

  it('break at TP1 puts everything from the first leg onward in set2', () => {
    const m = partitionPicksByRouteTP(picks(), route(), 'TP1')
    expect(m.get('pid-a')).toBe('set1') // lng 0.5 — before TP1
    expect([...m.values()].filter(s => s === 'set2')).toHaveLength(3) // b, c, d
  })

  it('returns an empty map for a stale break name (not a current waypoint)', () => {
    expect(partitionPicksByRouteTP(picks(), route(), 'TP9').size).toBe(0)
  })

  it('returns an empty map when the break names SP (would be all-set2 = no split)', () => {
    expect(partitionPicksByRouteTP(picks(), route(), 'SP').size).toBe(0)
  })

  it('returns an empty map when the route has fewer than two waypoints', () => {
    expect(partitionPicksByRouteTP(picks(), [{ name: 'SP', coord: [0, 0] }], 'TP2').size).toBe(0)
  })

  it('ignores non-pick markers (neutral / reject / KML)', () => {
    const m = partitionPicksByRouteTP(
      [
        pm({ id: 'k', photoId: undefined, name: 'k.jpg', lng: 0.5, lat: 0 }), // KML
        pm({ id: 'n', photoId: 'pid-n', name: 'n.jpg', lng: 0.5, lat: 0 }), // neutral
        pm({ id: 'r', photoId: 'pid-r', name: 'r.jpg', flag: 'reject', lng: 0.5, lat: 0 }),
        pm({ id: 'a', photoId: 'pid-a', name: 'a.jpg', flag: 'pick-track', lng: 2.5, lat: 0 }),
      ],
      route(),
      'TP2',
    )
    expect([...m.keys()]).toEqual(['pid-a'])
    expect(m.get('pid-a')).toBe('set2')
  })

  it('omits an unprojectable pick (non-finite coords) → editor default fill', () => {
    const m = partitionPicksByRouteTP(
      [pm({ id: 'x', photoId: 'pid-x', flag: 'pick-track', lng: NaN, lat: NaN })],
      route(),
      'TP2',
    )
    expect(m.has('pid-x')).toBe(false)
  })

  it('a pick exactly at the break TP vertex is set2 (at/after is inclusive)', () => {
    const m = partitionPicksByRouteTP(
      [pm({ id: 'v', photoId: 'pid-v', flag: 'pick-track', lng: 2, lat: 0 })], // == TP2 coord
      route(),
      'TP2',
    )
    expect(m.get('pid-v')).toBe('set2')
  })

  // Documents the known projection limitation (review Gap 1): on a route that
  // doubles back, a pick is assigned by its nearest point ALONG the route, which
  // can be the wrong limb. Here SP→TP1 (out) and TP1→TP2 (back) overlap on the
  // same line; a photo physically near the start but slightly past the midpoint
  // can project onto the return limb and land in set2. This is inherent to
  // chainage-by-nearest-point; the test pins the behavior so a future mitigation
  // (e.g. vertex-proximity tie-break) is a visible, deliberate change.
  it('out-and-back route: assignment is by nearest point along the route (documents the limb ambiguity)', () => {
    // SP at 0 → TP1 at 2 (out) → TP2 at 0 (back to start) → FP at -1.
    const uTurn: RouteWaypoint[] = [
      { name: 'SP', coord: [0, 0] },
      { name: 'TP1', coord: [2, 0] },
      { name: 'TP2', coord: [0, 0] },
      { name: 'FP', coord: [-1, 0] },
    ]
    // A pick at lng 1 lies on BOTH the out leg and the back leg; both are before
    // the break at TP2, and the tie goes to the earlier leg.
    const m = partitionPicksByRouteTP(
      [pm({ id: 'p', photoId: 'pid-p', flag: 'pick-track', lng: 1, lat: 0 })],
      uTurn,
      'TP2',
    )
    expect(m.get('pid-p')).toBe('set1')
  })

  it('degenerate route (all waypoints coincident) does not throw — assigns deterministically', () => {
    const coincident: RouteWaypoint[] = [
      { name: 'SP', coord: [5, 5] },
      { name: 'TP1', coord: [5, 5] },
      { name: 'TP2', coord: [5, 5] },
    ]
    // The pick is exactly in the break waypoint, which is inclusive → set2. The
    // contract we pin is "no throw, deterministic", not a specific sheet for a
    // degenerate route.
    let m!: Map<string, SetKey>
    expect(() => {
      m = partitionPicksByRouteTP(
        [pm({ id: 'p', photoId: 'pid-p', flag: 'pick-track', lng: 5, lat: 5 })],
        coincident,
        'TP2',
      )
    }).not.toThrow()
    expect(m.get('pid-p')).toBe('set2')
  })
})

// LMC-N02, 2026-12-29: turning-point photos were split by where they were taken.
// Many are false on purpose, so a false photo for TP 1 taken near TP 5 went to the
// second sheet. MZB 2026 has a real one: tp1.JPG, 16.5 NM from TP 1.
describe('turning-point photos go by the point they are filed under (2026-12-29)', () => {
  const turning = (photoId: string, name: string, lng: number, over: Partial<PhotoMarker> = {}) =>
    pm({ id: photoId, photoId, name, flag: 'pick-turning', lng, lat: 0, ...over })
  const split = (photos: PhotoMarker[], breakName = 'TP2') =>
    Object.fromEntries(partitionPicksByRouteTP(photos, route(), breakName))

  it('ignores the position: a false photo stays with the point it is shown for', () => {
    expect(split([turning('false-1', 'tp1.JPG', 3.9), turning('false-3', 'tp3.JPG', 0.1)]))
      .toEqual({ 'false-1': 'set1', 'false-3': 'set2' })
  })

  it('before the break is set 1, from it on set 2, start and finish included', () => {
    expect(split([
      turning('sp', 'sp.JPG', 4), turning('tp1', 'TP 1.jpg', 4), turning('tp2', 'tp2.jpg', 0),
      turning('tp3', 'TP3 (2).jpg', 0), turning('fp', 'fp.JPG', 0),
    ])).toEqual({ sp: 'set1', tp1: 'set1', tp2: 'set2', tp3: 'set2', fp: 'set2' })
  })

  it('a name that does not say a point gets no set, wherever the photo was taken', () => {
    expect(split([turning('a', 'DSC_0123.JPG', 0.1), turning('b', 'IMG_2.jpg', 3.9), turning('c', 'tp9.jpg', 3.9)])).toEqual({})
  })

  it('uses the name shown in the list, and needs no position for it', () => {
    expect(split([
      turning('renamed', 'DSC_0123.JPG', 0.1, { displayName: 'TP3' }),
      turning('no-gps', 'tp1.jpg', NaN, { lat: NaN }),
    ])).toEqual({ renamed: 'set2', 'no-gps': 'set1' })
  })

  it('counts exactly the turning-point photos that were left out', () => {
    const photos = [...picks(), turning('x', 'DSC_1.JPG', 1), turning('y', 'IMG_4.jpg', 3)]
    const count = (breakName: string | null) =>
      countTurningPicksToSort(photos, route(), breakName, partitionPicksByRouteTP(photos, route(), breakName))
    expect(count('TP2')).toBe(2)
    // No split: the editor fills the sheets in order and nothing is to be sorted.
    expect(count(null)).toBe(0)
    expect(count('TP9')).toBe(0)
  })

  it('counts them also when no photo at all could be split', () => {
    const photos = [turning('x', 'DSC_1.JPG', 1)]
    expect(countTurningPicksToSort(photos, route(), 'TP2', new Map())).toBe(1)
  })

  it('lists set 1, set 2 and the undecided in this order, each as it was', () => {
    // By file name "fp" comes first and would stand above the "Set 2" divider.
    const photos = [turning('d', 'DSC_1.JPG', 0), turning('fp', 'fp.jpg', 0), turning('sp', 'sp.jpg', 0),
      turning('tp1', 'tp1.jpg', 0), turning('tp2', 'tp2.jpg', 0)]
    const ids = (breakName: string | null) =>
      orderBySet(photos, partitionPicksByRouteTP(photos, route(), breakName)).map(m => m.photoId)
    expect(ids('TP2')).toEqual(['sp', 'tp1', 'fp', 'tp2', 'd'])
    expect(ids(null)).toEqual(['d', 'fp', 'sp', 'tp1', 'tp2'])
  })
})

describe('track photos on a curved leg (2026-12-29)', () => {
  it('RF_RED: a photo on the arc after CP 13 goes to the set that starts at CP 13', () => {
    // By the straight line it was nearer to the leg before the turn, so it went to
    // set 1 although the answer sheet measured the next leg.
    const { waypoints } = loadCourse(fixture('RF_RED.kml'))
    const arc = waypoints.find(w => w.name === 'CP 13')!.trackToNext!
    const photos = arc.slice(4, -3).map(([lng, lat], i) =>
      pm({ id: `p${i}`, photoId: `p${i}`, flag: 'pick-track', lng, lat }))
    expect(photos.length).toBeGreaterThan(20)
    const sets = partitionPicksByRouteTP(photos, waypoints, 'CP 13')
    expect(photos.map(p => sets.get(p.photoId!))).toEqual(photos.map(() => 'set2'))
  })

  it('a photo on the outer side of the break turn is at the break: set 2', () => {
    const turn: RouteWaypoint[] = [
      { name: 'SP', coord: [0, 0] }, { name: 'TP1', coord: [1, 0] }, { name: 'FP', coord: [1, 1] },
    ]
    const outside = pm({ id: 'o', photoId: 'o', flag: 'pick-track', lng: 1.001, lat: -0.001 })
    expect(partitionPicksByRouteTP([outside], turn, 'TP1').get('o')).toBe('set2')
  })
})

describe('listRouteTpOptions', () => {
  it('lists the turning points in route order, excluding SP and FP', () => {
    expect(listRouteTpOptions(route()).map(o => o.name)).toEqual(['TP1', 'TP2', 'TP3'])
  })

  it('returns [] for a route with only SP and FP (no turning points)', () => {
    expect(listRouteTpOptions([{ name: 'SP', coord: [0, 0] }, { name: 'FP', coord: [4, 0] }])).toEqual([])
  })

  it('returns [] for an empty waypoint list', () => {
    expect(listRouteTpOptions([])).toEqual([])
  })
})

describe('setBreakDividerIndex', () => {
  const setMap = (entries: Record<string, SetKey>): Map<string, SetKey> =>
    new Map(Object.entries(entries))

  it('returns -1 for an empty set map (no break)', () => {
    expect(setBreakDividerIndex(['a', 'b'], new Map())).toBe(-1)
  })

  it('points at the first set2 row that follows a set1 row', () => {
    const m = setMap({ a: 'set1', b: 'set1', c: 'set2', d: 'set2' })
    expect(setBreakDividerIndex(['a', 'b', 'c', 'd'], m)).toBe(2)
  })

  it('returns -1 when the group is wholly set1 (no within-group boundary)', () => {
    expect(setBreakDividerIndex(['a', 'b'], setMap({ a: 'set1', b: 'set1' }))).toBe(-1)
  })

  it('returns -1 when the group is wholly set2 (boundary lives in the other group)', () => {
    expect(setBreakDividerIndex(['c', 'd'], setMap({ c: 'set2', d: 'set2' }))).toBe(-1)
  })

  it('ignores ids missing from the set map', () => {
    const m = setMap({ a: 'set1', c: 'set2' })
    expect(setBreakDividerIndex(['a', 'b', 'c'], m)).toBe(2)
  })

  // Documents the best-effort behavior (review Gap 4): when the panel's filename
  // order disagrees with route order (a route that doubles back), the set1/set2
  // membership can interleave. The divider marks the FIRST set2 row that follows
  // a set1 row; a trailing set1 row then renders below the divider. This is
  // cosmetic — the editor obeys the per-photo `set`, not the divider — and the
  // test pins the "first boundary" rule so it can't silently regress.
  it('interleaved order: divider marks the first set2-after-set1, even with a trailing set1', () => {
    const m = setMap({ a: 'set1', b: 'set2', c: 'set1', d: 'set2' })
    expect(setBreakDividerIndex(['a', 'b', 'c', 'd'], m)).toBe(1)
  })

  it('leading set2 then set1 then set2: no divider until a set1 has been seen', () => {
    const m = setMap({ a: 'set2', b: 'set1', c: 'set2' })
    expect(setBreakDividerIndex(['a', 'b', 'c'], m)).toBe(2)
  })
})

describe('resolveSetBreakName', () => {
  it('returns null for precision regardless of the chosen break (single-set)', () => {
    expect(resolveSetBreakName('precision', 'TP2')).toBeNull()
  })

  it('passes the break name through for rally (and any non-precision discipline)', () => {
    expect(resolveSetBreakName('rally', 'TP2')).toBe('TP2')
    expect(resolveSetBreakName('web', 'TP2')).toBe('TP2')
  })

  it('normalizes an absent break to null (no break chosen)', () => {
    expect(resolveSetBreakName('rally', null)).toBeNull()
    expect(resolveSetBreakName('rally', undefined)).toBeNull()
    expect(resolveSetBreakName(null, undefined)).toBeNull()
  })
})
