import { describe, expect, it } from 'vitest'
import { CHART, conic } from '../projection'

describe('the projection of the chart', () => {
  // Computed once with PROJ (proj4js 2.x, +proj=lcc +lat_1=49 +lat_2=51 +lat_0=50 +lon_0=15 +datum=WGS84), not with this code.
  it.each([
    [[14.0861, 50.2267], [-65203.093, 25610.735]],
    [[15, 50], [0, 0]],
    [[12.1, 48.6], [-213869.519, -151546.644]],
    [[18.8, 51.0], [266636.42, 118002.556]],
    [[16.6068, 49.1951], [117097.295, -88253.477]],
  ] as const)('puts %j where PROJ puts it, to a millimetre', (place, [x, y]) => {
    const [east, north] = CHART.forward([place[0], place[1]])
    expect(Math.abs(east - x)).toBeLessThan(0.001)
    expect(Math.abs(north - y)).toBeLessThan(0.001)
  })

  it('finds the place of a spot on the chart, as PROJ does', () => {
    const [lng, lat] = CHART.inverse(-29700, 21000)
    expect(lng).toBeCloseTo(14.58406167, 8)
    expect(lat).toBeCloseTo(50.18808227, 8)
  })

  it('agrees with the worked example of Snyder (1987, p. 296): Clarke 1866, parallels 33° and 45°', () => {
    const usa = conic({ a: 6_378_206.4, rf: 294.978698214, parallel1: 33, parallel2: 45, originLat: 23, originLng: -96 })
    const [x, y] = usa.forward([-75, 35])
    expect(x).toBeCloseTo(1_894_410.9, 1)
    expect(y).toBeCloseTo(1_564_649.5, 1)
    // The same example gives the scale there as 0.9970171.
    expect(usa.scaleAt(35)).toBeCloseTo(0.9970171, 6)
    const [lng, lat] = usa.inverse(x, y)
    expect(lng).toBeCloseTo(-75, 9)
    expect(lat).toBeCloseTo(35, 9)
  })

  it('is true to scale on both standard parallels and 0.015 % short between them', () => {
    expect(CHART.scaleAt(49)).toBeCloseTo(1, 12)
    expect(CHART.scaleAt(51)).toBeCloseTo(1, 12)
    expect(1 - CHART.scaleAt(50)).toBeGreaterThan(0.00014)
    expect(1 - CHART.scaleAt(50)).toBeLessThan(0.00016)
  })

  it('comes back from every corner of Czechia to a tenth of a millimetre', () => {
    for (const place of [[12.09, 50.25], [18.86, 49.52], [14.32, 48.55], [14.82, 51.06]] as const) {
      const [x, y] = CHART.forward([place[0], place[1]]), [lng, lat] = CHART.inverse(x, y)
      expect(Math.abs(lng - place[0])).toBeLessThan(1e-9)
      expect(Math.abs(lat - place[1])).toBeLessThan(1e-9)
    }
  })
})
