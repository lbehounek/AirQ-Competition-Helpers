// Faults of the search for a way along map lines that the owner found on 2027-01-01, each with
// the test that fails on the code before. Only what the package gave out before as well is used
// here (`wayAlong`, `legOptions`, `suggest`, `Network`), so the same file runs against that code.
//
// The owner's rule: a way along a road, a railway, a river or a power line is offered ONLY when
// both turning points lie on it. Nothing may jump away from a point. The way is the line a
// person would draw by hand: the main road, no weaving, no turning back.

import { describe, expect, it } from 'vitest'
import { distanceM, legOptions, Network, suggest, wayAlong, type LegOption, type LngLat } from '../src/index.ts'

// A unit is 1/100000 of a degree: 0.72 m to the east and 1.11 m to the north.
const EAST_M = 0.7177, NORTH_M = 1.11195
const edge = (kind: number, numbers: string, ...points: number[]) =>
  ({ kind, ...(numbers && { numbers }), points: Int32Array.from(points.map((value, i) => (i % 2 ? 5_000_000 : 1_500_000) + value)) })
const at = (x: number, y: number): LngLat => [(1_500_000 + x) / 100_000, (5_000_000 + y) / 100_000]
const network = (...edges: ReturnType<typeof edge>[]) => { const made = new Network(); made.add(edges); return made }
/** The places of a way in units, as exact as they are. */
const units = (way: LegOption | null) => way!.points.map(([x, y]) => [x * 100_000 - 1_500_000, y * 100_000 - 5_000_000])
/** The largest change of heading along a way, in degrees. */
function sharpestTurn(way: LegOption | null): number {
  const places = units(way).map(([x, y]) => [x * EAST_M, y * NORTH_M])
  let sharpest = 0
  for (let i = 1; i < places.length - 1; i += 1) {
    const before = Math.atan2(places[i][1] - places[i - 1][1], places[i][0] - places[i - 1][0])
    const after = Math.atan2(places[i + 1][1] - places[i][1], places[i + 1][0] - places[i][0])
    sharpest = Math.max(sharpest, Math.abs(((after - before) * 180 / Math.PI + 540) % 360 - 180))
  }
  return sharpest
}
// Classes of the data: roads 0 motorway, 2 I. class, 3 II. class, 4 III. class, 6 street, 7 slip road.
const MOTORWAY = 0, FIRST = 2, SECOND = 3, THIRD = 4, STREET = 6, SLIP = 7

describe('a way begins and ends only on the line (2027-01-01)', () => {
  const road = network(edge(SECOND, '', 0, 0, 20_000, 0))
  // The way jumped 4 km across the fields to a line and back: Slaný - Panenský Týnec along power lines.
  it('is offered from a point 24 m beside the road, not from one 26 m beside it', () => {
    expect(wayAlong({ road }, 'road', at(1000, 24 / NORTH_M), at(15_000, 0))).not.toBeNull()
    expect(wayAlong({ road }, 'road', at(1000, 26 / NORTH_M), at(15_000, 0))).toBeNull()
    expect(wayAlong({ road }, 'road', at(1000, 0), at(15_000, -26 / NORTH_M))).toBeNull()
  })
  it('is not offered along a power line or a railway a kilometre from the points', () => {
    const line = network(edge(0, '', 0, 900, 20_000, 900))
    for (const along of ['power', 'rail', 'water', 'mix'] as const) {
      expect(wayAlong({ power: line, rail: line, water: line }, along, at(1000, 0), at(15_000, 0))).toBeNull()
    }
  })
  it('as a combination is not offered from a point that lies only on a stream or a field road', () => {
    // A stream into a river, and a field road along the stream. A combination takes neither of the two small ones.
    const water = network(edge(0, '', 0, 0, 20_000, 0), edge(2, '', 1000, 0, 1000, 5000)), lane = network(edge(0, '', 1000, 0, 1000, 5000))
    expect(wayAlong({ water, lane }, 'mix', at(1000, 0), at(15_000, 0))).not.toBeNull()
    expect(wayAlong({ water, lane }, 'mix', at(1000, 900), at(15_000, 0))).toBeNull()
  })
  // The search weighed 3 m per metre of hop against the class of the road: a point ON a street
  // began its way on the better road beside it (20 of 532 such ends, up to 1.5 km away).
  it('stays on the street the point lies on, with a bigger road 20 m beside it', () => {
    // The two meet only at the far end.
    const roads = network(edge(STREET, '', 0, 0, 14_000, 0, 15_000, 18), edge(FIRST, '1', -3000, 18, 15_000, 18), edge(FIRST, '1', 15_000, 18, 20_000, 18))
    const way = wayAlong({ road: roads }, 'road', at(1000, 0), at(20_000, 18))
    expect(units(way).slice(0, 2).map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([[1000, 0], [14_000, 0]])
  })
  it('takes another line within 25 m only when the one the point lies on leads nowhere', () => {
    // A cut-off piece under the point, and the road 17 m away.
    const roads = network(edge(STREET, '', 500, 0, 1500, 0), edge(SECOND, '', -3000, 15, 20_000, 15))
    expect(wayAlong({ road: roads }, 'road', at(1000, 0), at(15_000, 15))).not.toBeNull()
  })
  // The leg went from the point to its foot on the line first: a stub straight across the road.
  it('is drawn from the point into the line, without a stub across the road or a turn at the joint', () => {
    // A road with a place every 7 m near its beginning, the first point 20 m beside it.
    const bends = Array.from({ length: 40 }, (_, i) => [900 + i * 10, 0]).flat()
    const way = wayAlong({ road: network(edge(SECOND, '', 0, 0, ...bends, 20_000, 0)) }, 'road', at(1000, 18), at(15_000, -18))
    expect(way!.points[0]).toEqual(at(1000, 18))
    expect(way!.points[way!.points.length - 1]).toEqual(at(15_000, -18))
    expect(sharpestTurn(way)).toBeLessThan(50)
    // It never leaves the road by more than the point lies beside it.
    for (const [, y] of units(way)) expect(Math.abs(y)).toBeLessThanOrEqual(18)
  })
  it('along the other carriageway of the same road needs no hook through the next junction', () => {
    // Two carriageways of D1, 12 m apart, joined only at their ends; the points lie on different ones.
    const motorway = network(
      edge(MOTORWAY, '1', 0, 5, 30_000, 5), edge(MOTORWAY, '1', 0, -6, 30_000, -6), edge(SLIP, '', 0, 5, 0, -6), edge(SLIP, '', 30_000, 5, 30_000, -6),
    )
    const way = wayAlong({ road: motorway }, 'road', at(5000, 5), at(20_000, -6))
    expect(way!.lengthM).toBeLessThan(distanceM([at(5000, 5), at(20_000, -6)]) + 300)
    expect(sharpestTurn(way)).toBeLessThan(50)
  })
})

describe('a way along roads is the main road (2027-01-01)', () => {
  // A motorway cost 1.6 times a road between villages: of 30 legs with both ends on a motorway 5 stayed
  // on it. Slaný - Panenský Týnec on D7: 17.5 km along the lanes on both sides, a quarter of it on D7.
  it('stays on the motorway both points lie on, and does not weave along the road beside it', () => {
    const roads = network(
      edge(MOTORWAY, '7', 0, 0, 2000, 0), edge(MOTORWAY, '7', 2000, 0, 18_000, 0), edge(MOTORWAY, '7', 18_000, 0, 20_000, 0),
      edge(SLIP, '', 2000, 0, 2000, 300), edge(THIRD, '23721', 2000, 300, 10_000, 800, 18_000, 300), edge(SLIP, '', 18_000, 300, 18_000, 0),
    )
    expect(units(wayAlong({ road: roads }, 'road', at(0, 0), at(20_000, 0))).every(([, y]) => Math.abs(y) < 1)).toBe(true)
  })
  it('stays on the main road when that is a little longer than a chain of local roads', () => {
    // I/16 in an arc of 15.0 km, and streets of 14.2 km straight through.
    const roads = network(edge(FIRST, '16', 0, 0, 10_000, 2400, 20_000, 0), edge(STREET, '', 0, 0, 20_000, 0))
    expect(units(wayAlong({ road: roads }, 'road', at(0, 0), at(20_000, 0))).map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([[0, 0], [10_000, 2400], [20_000, 0]])
  })
  // The opposite fault, which making the big roads cheap brings: II/607 beside D7 was left for the
  // motorway on 59 % of its length. Both points lie on 607, so a metre of any other road costs 1.3 times more.
  it.each([['a motorway', MOTORWAY], ['a I. class road', FIRST]])('stays on the numbered road both points lie on, with %s beside it', (_name, big) => {
    // The first piece of the old road with its number, or without: then the first point is one junction off 607.
    const roads = (first: string) => network(
      edge(SECOND, first, 0, 0, 2000, 0), edge(SECOND, '607', 2000, 0, 10_000, 1500, 18_000, 0), edge(SECOND, '607', 18_000, 0, 20_000, 0),
      edge(SLIP, '', 2000, 0, 2000, -200), edge(big, '7', 2000, -200, 18_000, -200), edge(SLIP, '', 18_000, -200, 18_000, 0),
    )
    expect(units(wayAlong({ road: roads('607') }, 'road', at(0, 0), at(20_000, 0))).every(([, y]) => y > -1)).toBe(true)
    // Without a number in common the bigger road is the way.
    expect(units(wayAlong({ road: roads('') }, 'road', at(0, 0), at(20_000, 0))).some(([, y]) => y < -100)).toBe(true)
  })
  it('does not change to another number for a piece that is only a little shorter', () => {
    // I/22 bends around a village; III/1234 cuts the bend and saves 150 m.
    const roads = network(
      edge(FIRST, '22', 0, 0, 5000, 0), edge(FIRST, '22', 5000, 0, 7000, 1100, 9000, 0), edge(FIRST, '22', 9000, 0, 20_000, 0), edge(FIRST, '1234', 5000, 0, 9000, 0),
    )
    expect(units(wayAlong({ road: roads }, 'road', at(0, 0), at(20_000, 0))).some(([, y]) => y > 1000)).toBe(true)
  })
})

describe('a way does not turn back (2027-01-01)', () => {
  // A 14.39353,50.17127 -> B 14.62721,50.0132: 9.7 km east on one track, 176 degrees, back on the other.
  it('along a double track that is joined only beyond the place where the way branches off', () => {
    const tracks = [
      edge(0, '', 0, 0, 5000, 0), edge(0, '', 5000, 0, 20_000, 0), // the track of the first point
      edge(0, '', 5000, 5, 10_000, 5), edge(0, '', 10_000, 5, 20_000, 5), // the second track begins blind: its switch is not in the data
      edge(0, '', 20_000, 0, 20_000, 5), edge(0, '', 10_000, 5, 9000, 2000, 9000, 9000), // the switch at the far end, and the branch
    ]
    expect(wayAlong({ rail: network(...tracks) }, 'rail', at(0, 0), at(9000, 9000))).toBeNull()
    // With a link between the tracks where the second one begins, as the data have them now, there is a way.
    const linked = wayAlong({ rail: network(...tracks, edge(2, '', 5000, 0, 5000, 5)) }, 'rail', at(0, 0), at(9000, 9000))
    // 5 km on the first track, 5 km on the second, and the branch; through the far switch it is 31 km.
    expect(linked!.lengthM).toBeLessThan(18_000)
  })
  it('takes the fork without the turn when that way is only a little longer', () => {
    // The line to the end leaves the track backwards, at 137 degrees. A kilometre on, a loop leads into it the right way round.
    const tracks = network(
      edge(0, '', 0, 0, 10_000, 0), edge(0, '', 10_000, 0, 9000, 600), edge(0, '', 9000, 600, 0, 5000),
      edge(0, '', 10_000, 0, 12_000, 0, 12_600, 350, 12_000, 700, 9000, 600),
    )
    const way = wayAlong({ rail: tracks }, 'rail', at(8000, 0), at(0, 5000))
    expect(units(way).some(([x]) => x > 12_500)).toBe(true)
    // Without the loop there is only the way that turns back, and that is none.
    const blind = network(edge(0, '', 0, 0, 10_000, 0), edge(0, '', 10_000, 0, 9000, 600), edge(0, '', 9000, 600, 0, 5000), edge(0, '', 10_000, 0, 12_000, 0))
    expect(wayAlong({ rail: blind }, 'rail', at(8000, 0), at(0, 5000))).toBeNull()
  })
  // A 17.06117,49.47302 -> B 17.15741,49.33398: into the substation on one line, out on its neighbour, 4.5 km doubled.
  it('into a substation on one power line and out on the one beside it', () => {
    // The line of the first point ends in the substation; its neighbour leaves it 33 m beside it and turns away after 1.4 km.
    const lines = network(
      edge(1, '', -20_000, 0, 10_000, 0), edge(3, '', 10_000, 0, 10_000, 30), edge(1, '', 10_000, 30, 8000, 30, 20_000, 12_000), edge(1, '', 10_000, 0, 20_000, 0),
    )
    expect(wayAlong({ power: lines }, 'power', at(-20_000, 0), at(20_000, 12_000))).toBeNull()
    // The same line on to the next place is a way.
    expect(wayAlong({ power: lines }, 'power', at(-20_000, 0), at(20_000, 0))).not.toBeNull()
  })
  it('but follows a hairpin of a road and a meander of a river, which are what the line does', () => {
    const hairpin = network(edge(SECOND, '', 0, 0, 3000, 0, 3050, 30, 3000, 60, 1500, 90, 1450, 120, 1500, 150, 4000, 200))
    expect(wayAlong({ road: hairpin }, 'road', at(0, 0), at(4000, 200))).not.toBeNull()
    const meander = network(edge(0, '', 0, 0, 2000, 0, 2100, 100, 2000, 200, 1000, 300, 900, 400, 1000, 500, 4000, 600))
    expect(wayAlong({ water: meander }, 'water', at(0, 0), at(4000, 600))).not.toBeNull()
  })
})

describe('a combined way is no patchwork (2027-01-01)', () => {
  // A combined way changed its line 4 times in the median; 67 % had a piece under 500 m.
  const road = network(edge(SECOND, '', 0, 0, 20_000, 0))
  // Six short pieces of other lines beside the road, each leaving it and coming back after 700 m.
  const piece = (x: number) => edge(0, '', x, 0, x + 500, 120, x + 1000, 0)
  const rail = network(piece(2000), piece(8000)), water = network(piece(4000), piece(12_000)), power = network(piece(6000), piece(14_000))
  it('stays on the road instead of changing to every short piece of another line', () => {
    const way = wayAlong({ road, rail, water, power }, 'mix', at(0, 0), at(20_000, 0))
    expect(units(way).every(([, y]) => Math.abs(y) < 1)).toBe(true)
    // So it is the road, and not offered twice.
    expect(legOptions({ road, rail, water, power }, at(0, 0), at(20_000, 0)).map(({ along }) => along)).toEqual(['straight', 'road'])
  })
  it('still changes where another line leads there much shorter', () => {
    const around = network(edge(SECOND, '', 0, 0, 10_000, 6000, 20_000, 0)), river = network(edge(0, '', 5000, 3000, 15_000, 3000))
    const way = wayAlong({ road: around, water: river }, 'mix', at(0, 0), at(20_000, 0))
    expect(units(way).map(([x, y]) => [Math.round(x), Math.round(y)])).toEqual([[0, 0], [5000, 3000], [15_000, 3000], [20_000, 0]])
  })
  // "Vést podél mapy" took the combination for 38 and 39 of 40 legs.
  it('is not suggested before a road that is as short', () => {
    const option = (along: LegOption['along'], detour: number): LegOption => ({ along, points: [], lengthM: 10_000 * detour, detour } as LegOption)
    expect(suggest([[option('straight', 1), option('road', 1.12), option('mix', 1.1)]])[0]!.along).toBe('road')
    expect(suggest([[option('straight', 1), option('road', 1.4), option('mix', 1.1)]])[0]!.along).toBe('mix')
    expect(suggest([[option('straight', 1), option('mix', 1.3)]])[0]!.along).toBe('mix')
  })
})

describe('a way is the same whatever was loaded before (2027-01-01)', () => {
  // The search was not bounded, the loaded data were: a leg without a way got one of 52 km
  // after the tiles of its neighbourhood had been loaded for another leg.
  it('and does not use lines beyond the room around the leg', () => {
    const near = [edge(0, '', 0, 0, 3000, 0), edge(0, '', 37_000, 0, 40_000, 0)]
    // The leg is 28.7 km, so its room is 14.4 km. 16.7 km to the north the two pieces are joined.
    const far = [edge(0, '', 0, 0, 0, 15_000), edge(0, '', 0, 15_000, 40_000, 15_000), edge(0, '', 40_000, 15_000, 40_000, 0)]
    const fresh = wayAlong({ water: network(...near) }, 'water', at(0, 0), at(40_000, 0))
    expect(wayAlong({ water: network(...near, ...far) }, 'water', at(0, 0), at(40_000, 0))).toEqual(fresh)
    expect(wayAlong({ water: network(...far, ...near) }, 'water', at(0, 0), at(40_000, 0))).toEqual(fresh)
    expect(fresh).toBeNull()
    // Within the room it is a way.
    const around = [edge(0, '', 0, 0, 0, 10_000), edge(0, '', 0, 10_000, 40_000, 10_000), edge(0, '', 40_000, 10_000, 40_000, 0)]
    expect(wayAlong({ water: network(...near, ...around) }, 'water', at(0, 0), at(40_000, 0))).not.toBeNull()
  })
})
