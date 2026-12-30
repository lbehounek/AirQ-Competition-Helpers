// A course file with hundreds of separate lines froze the page: every end of a line was
// compared with every other one, for every leg. 800 lines drawn beside the course took
// 3.4 s, a course stored as 1950 two-point lines 5.4 s and 3000 lines 97 s, each time
// the map was drawn again (review, 2026-12-29).

import { beforeAll, describe, expect, it } from 'vitest'
import type { Feature, GeoJSON } from 'geojson'
import { buildLegTracks } from '../src/corridors/legTracks'
import { type DrawnLine, MAX_JUMPS, type Pass, TooManyJumps, wayFinder } from '../src/corridors/waySearch'
import { corridorConfig } from '../src/corridors/preciseCorridor'
import { calculateDistance } from '../src/corridors/segments'
import { computeRoute } from '../src/routeImport/computeRoute'
import { buildCourse } from './support/courseMatcher'

type XY = [number, number]
const NM = 1852
/** A place `x` NM east and `y` NM north of the middle, as [lng, lat] near 50° N. */
const at = ([x, y]: XY): XY => [15 + (x * NM) / (111_195 * Math.cos((50 * Math.PI) / 180)), 50 + (y * NM) / 111_195]
const line = (points: XY[]): Feature =>
  ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map(at) } })

/** Fourteen points on a zigzag round the middle, 40 NM across. */
const ROUTE = Array.from({ length: 14 }, (_, i): XY => [Math.cos((i / 14) * 6) * 20 + (i % 2) * 4, Math.sin((i / 14) * 6) * 20])
const NAMES = ROUTE.map((_, i) => (i === 0 ? 'SP' : i === ROUTE.length - 1 ? 'FP' : `TP ${i}`))
const courseOf = (lines: Feature[]): GeoJSON => ({
  type: 'FeatureCollection',
  features: [...lines, ...ROUTE.map((p, i): Feature =>
    ({ type: 'Feature', properties: { name: NAMES[i] }, geometry: { type: 'Point', coordinates: at(p) } }))],
})
/** Three-point lines spread over the course, as a map layer drawn beside it, or `eastNm` further east. */
const layer = (count: number, eastNm = 0) => Array.from({ length: count }, (_, i) => {
  const [x, y] = [((i * 7.3) % 50) - 25 + eastNm, ((i * 3.1) % 50) - 25]
  return line([[x, y], [x + 1, y + 0.3], [x + 2, y]])
})
/** The course as pieces of two points, `perLeg` on each leg, `waveNm` aside every second one. */
const inPieces = (perLeg: number, waveNm = 0) => {
  const points = ROUTE.slice(1).flatMap((to, i) => Array.from({ length: perLeg }, (_, k): XY => {
    const [x, y] = ROUTE[i]
    return [x + ((to[0] - x) * k) / perLeg, y + ((to[1] - y) * k) / perLeg + (k % 2) * waveNm]
  })).concat([ROUTE[ROUTE.length - 1]])
  return points.slice(1).map((to, i) => line([points[i], to]))
}
/** Straight lines of 1 km crossing each other in a square of 5 NM around SP. */
const tangle = (count: number) => {
  let state = 5
  const random = () => (state = (state * 1_664_525 + 1_013_904_223) >>> 0) / 2 ** 32
  return Array.from({ length: count }, () => {
    const [x, y] = [ROUTE[0][0] + random() * 5 - 2.5, ROUTE[0][1] + random() * 5 - 2.5]
    const heading = random() * 2 * Math.PI
    return line([[x, y], [x + 0.54 * Math.cos(heading), y + 0.54 * Math.sin(heading)]])
  })
}

/** Processor time of `work` in ms; the clock would also count the other tests running. */
function cpuMs(work: () => void): number {
  const start = process.cpuUsage()
  work()
  const { user, system } = process.cpuUsage(start)
  return (user + system) / 1000
}
/** Between the 0.3 s it takes now and the 3 s and more it took. */
const LIMIT_MS = 1500

/** A photo 100 m to the side of the middle of every leg. */
const PHOTOS = ROUTE.slice(1).map((to, i) => {
  const [lng, lat] = at([(ROUTE[i][0] + to[0]) / 2 + 0.05, (ROUTE[i][1] + to[1]) / 2])
  return { id: NAMES[i], lng, lat }
})

describe('a course file with very many lines (2026-12-29)', () => {
  // The first run also pays for the compilation of the code.
  beforeAll(() => { buildCourse(courseOf([line(ROUTE)])) })

  for (const [name, lines, legsDrawn] of [
    ['800 other lines around the course', [line(ROUTE), ...layer(800)], 13],
    ['the course in 1950 pieces of two points', inPieces(150), 13],
    // On the shorter legs such pieces are under 500 m and too crooked to be joined, so
    // they count as decoration, as they did before.
    ['the course in 1950 pieces that are not in one direction', inPieces(150, 0.03), 6],
  ] as const) {
    it(`does not freeze the page: ${name}`, () => {
      const file = courseOf([...lines])
      let course: ReturnType<typeof buildCourse> | null = null
      expect(cpuMs(() => { course = buildCourse(file) })).toBeLessThan(LIMIT_MS)
      expect(course!.waypoints.filter(w => w.trackToNext)).toHaveLength(legsDrawn)
      if (legsDrawn < 13) return
      const matches = course!.match(PHOTOS)
      expect(PHOTOS.map(p => matches[p.id]?.startName)).toEqual(PHOTOS.map(p => p.id))
    })
  }

  it('other lines around the course do not change its legs', () => {
    const points = ROUTE.map(p => ({ coord: at(p) }))
    expect(buildLegTracks(courseOf([line(ROUTE), ...layer(800)]), points))
      .toEqual(buildLegTracks(courseOf([line(ROUTE)]), points))
  })

  it('gives up on thousands of lines over each other, says so and measures straight legs', () => {
    const file = courseOf([line(ROUTE), ...tangle(3000)])
    let warnings: ReturnType<typeof computeRoute>['warnings'] = []
    // Without the limit this takes about 10 s.
    expect(cpuMs(() => { ({ warnings } = computeRoute(file, corridorConfig('rally', false))) })).toBeLessThan(6000)
    expect(warnings[0]).toEqual({ key: 'tooManyLines', count: expect.any(Number) })
    const course = buildCourse(file)
    expect(course.waypoints.filter(w => w.trackToNext)).toEqual([])
    const matches = course.match(PHOTOS)
    expect(PHOTOS.map(p => matches[p.id]?.startName)).toEqual(PHOTOS.map(p => p.id))
  })

  it('does not warn about an ordinary course, nor about 800 other lines', () => {
    for (const lines of [[line(ROUTE)], [line(ROUTE), ...layer(800)]]) {
      const { warnings } = computeRoute(courseOf(lines), corridorConfig('rally', false))
      expect(warnings.filter(w => w.key === 'tooManyLines')).toEqual([])
    }
  })

  it('leaves out lines far from the route only when there are very many', () => {
    // The leg from TP 5 on is missing in the file, except for a detour of 60 NM.
    const [from, to] = [ROUTE[5], ROUTE[6]]
    const detour = line([from, [from[0] - 60, from[1]], to])
    const drawn = [line(ROUTE.slice(0, 6)), detour, line(ROUTE.slice(6))]
    const points = ROUTE.map(p => ({ coord: at(p) }))
    expect(buildLegTracks(courseOf(drawn), points)[5]).toHaveLength(3)
    // A layer 200 NM away is left out. The detour stays, because it begins at the route.
    const far = layer(800, 200)
    expect(buildLegTracks(courseOf([...drawn, ...far]), points)).toEqual(buildLegTracks(courseOf(drawn), points))
  })
})

describe('the search for ways', () => {
  /** A line of the file as the search takes it. */
  const drawn = (...vertices: XY[]): DrawnLine => {
    const alongM = vertices.reduce<number[]>((out, v, i) =>
      [...out, i === 0 ? 0 : out[i - 1] + calculateDistance(vertices[i - 1], v)], [])
    return { vertices, alongM, lengthM: alongM[alongM.length - 1] }
  }
  let state = 11
  const random = () => (state = (state * 1_664_525 + 1_013_904_223) >>> 0) / 2 ** 32

  /** The price of the cheapest way, found by trying all orders of the lines between. */
  function cheapest(lines: DrawnLine[], from: Pass, to: Pass): number {
    const price = (a: number, b: number) => Math.abs(b - a) * (b < a ? 0.00101 : 0.001)
    let best = Infinity
    /** Stand at `point` with `used` lines flown for `cost`, and try everything that can follow. */
    const go = (point: XY, used: number[], cost: number) => {
      if (cost >= best) return
      const { vertices, lengthM } = lines[to.line]
      const entry = to.forward ? vertices[0] : vertices[vertices.length - 1]
      const start = to.forward ? 0 : lengthM
      best = Math.min(best, cost + calculateDistance(point, entry) + price(start, to.alongM))
      lines.forEach((between, i) => {
        if (used.includes(i)) return
        const [a, b] = [between.vertices[0], between.vertices[between.vertices.length - 1]] as XY[]
        go(b, [...used, i], cost + calculateDistance(point, a) + price(0, between.lengthM))
        go(a, [...used, i], cost + calculateDistance(point, b) + price(between.lengthM, 0))
      })
    }
    const { vertices, lengthM } = lines[from.line]
    go((from.forward ? vertices[vertices.length - 1] : vertices[0]) as XY, [from.line],
      price(from.alongM, from.forward ? lengthM : 0))
    return best
  }

  it('finds the cheapest way, compared with trying them all', () => {
    for (let round = 0; round < 150; round++) {
      const lines = Array.from({ length: 5 }, () => {
        const [x, y] = [random() * 4, random() * 4]
        return drawn(at([x, y]), at([x + random() - 0.5, y + random() - 0.5]))
      })
      const pass = (line: number): Pass =>
        ({ line, alongM: random() * lines[line].lengthM, offsetM: 0, forward: random() < 0.5 })
      const [from, to] = [pass(0), pass(4)]
      const [way] = wayFinder(lines)(from, [to], [], Infinity)
      // The way may also go through the whole last line before it comes back to it;
      // that turns back on itself and is refused, so only a found way is compared.
      if (way) expect(way.cost).toBeCloseTo(cheapest(lines, from, to), 6)
    }
  })

  it('stops when it has looked at too many jumps', () => {
    const lines = Array.from({ length: 6 }, (_, i) => drawn(at([i, 0]), at([i + 0.5, 0])))
    const from: Pass = { line: 0, alongM: 0, offsetM: 0, forward: true }
    const to: Pass = { ...from, line: 5 }
    expect(wayFinder(lines, MAX_JUMPS)(from, [to], [], Infinity)[0]?.runs).toHaveLength(6)
    expect(() => wayFinder(lines, 3)(from, [to], [], Infinity)).toThrow(TooManyJumps)
  })
})
