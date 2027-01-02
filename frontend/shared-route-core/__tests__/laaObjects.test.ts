// Photos and signs against the rules of LAA ČR (Sportovní řád UL 2026). Each test names its article.
import { describe, expect, it } from 'vitest'
import {
  buildCourseMatcher, computeRoute, corridorConfig, GROUND_MARKER_TYPES, firstSignOf, LAA_LETTERS, LAA_ONLY, LAA_SYMBOLS, laaObjectBreaches, signsOf,
  type GroundMarker, type GroundMarkerType, type LaaObjectBreach, type PhotoMarker,
} from '../src'
import type { FeatureCollection } from 'geojson'

const UL = corridorConfig('ul', false)
const KM = 1000 / 111_194.93
/** A place by kilometres to the north of the start and to the east of the course. */
const at = (km: number, east = 0) => ({ lng: 15 + (east * KM) / Math.cos(((50 + km * KM) * Math.PI) / 180), lat: 50 + km * KM })
const place = (km: number, east = 0) => { const { lng, lat } = at(km, east); return [lng, lat] }

/** SP, TP 1 after 20 km, TP 2 after 40 km and FP after 60 km, straight to the north. */
const COURSE = (() => {
  const points: ReadonlyArray<readonly [string, number]> = [['SP', 0], ['TP 1', 20], ['TP 2', 40], ['FP', 60]]
  const geojson: FeatureCollection = {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: points.map(([, km]) => place(km)) } },
      ...points.map(([name, km]) => ({ type: 'Feature' as const, properties: { name }, geometry: { type: 'Point' as const, coordinates: place(km) } })),
    ],
  }
  return buildCourseMatcher(computeRoute(geojson, UL).route, UL)
})()

const photo = (id: string, km: number, east = 0, over: Partial<PhotoMarker> = {}): PhotoMarker => ({ id, ...at(km, east), name: `${id}.jpg`, photoId: `pm-${id}`, flag: 'pick-track', ...over })
const sign = (id: string, type: GroundMarkerType, km: number, east = 0): GroundMarker => ({ id, type, ...at(km, east) })
const check = (photos: readonly PhotoMarker[], signs: readonly GroundMarker[] = [], ulClass: 'A' | 'B' = 'B') => laaObjectBreaches({ course: COURSE, photos, signs, ulClass })
const rules = (found: readonly LaaObjectBreach[]) => found.map(({ rule }) => rule)

describe('where a photo or a sign may lie', () => {
  it('2.8.7(a), (b): at most 200 m from the axis, measured to 0.01 km', () => {
    expect(check([photo('a', 10, 0.2), photo('b', 15, -0.204)])).toEqual([])
    expect(check([photo('c', 10, 0.21)])).toEqual([{ rule: 'farFromAxis', article: '2.8.7(a)(b)', id: 'c', valueM: 210, limitM: 200 }])
    expect(rules(check([], [sign('s', 'PI', 10, 0.3)], 'A'))).toEqual(['farFromAxis'])
  })

  it('2.8.7(a), (b): not within 2 km after a turning point, but right before one', () => {
    expect(check([photo('a', 21.5)])).toEqual([{ rule: 'soonAfterPoint', article: '2.8.7(a)(b)', id: 'a', from: 'TP 1', valueM: 1500, limitM: 2000 }])
    expect(check([photo('b', 22.01), photo('c', 19.9), photo('d', 26)], [], 'A')).toEqual([])
  })

  it('the start is no turning point: a photo and a sign may lie right behind it (owner, 2027-01-02)', () => {
    expect(check([photo('a', 0), photo('b', 2.5)], [sign('s', 'PI', 5)])).toEqual([])
    expect(check([photo('a', 0.3, 0.1)])).toEqual([])
  })

  it('2.10.2(a): nothing before the start and nothing behind the finish', () => {
    expect(check([photo('a', -0.15), photo('b', 60.15)])).toMatchObject([
      { rule: 'outsideCourse', article: '2.10.2(a)', id: 'a', valueM: 150 }, { rule: 'outsideCourse', id: 'b', valueM: 150 },
    ])
    // Beside the two points themselves is still on the course.
    expect(check([photo('a', 0, 0.15), photo('b', 60, -0.15)])).toEqual([])
  })

  it('2.8.7(c), (d): 200 to 400 m is neither a true object nor a false one, in every class', () => {
    for (const ulClass of ['A', 'B'] as const) expect(rules(check([photo('a', 10, 0.39)], [], ulClass))).toEqual(['farFromAxis'])
  })

  it('2.8.7(c), (f)(8): beyond 400 m it is a false one, which only class B forbids', () => {
    expect(check([photo('a', 10, 0.6)], [], 'A')).toEqual([])
    expect(check([photo('a', 10, 0.6)])).toEqual([{ rule: 'falseObject', article: '2.8.7(f)(8)', id: 'a', why: 'far', valueM: 600 }])
    // A false one does not have to keep 2 km from a turning point.
    expect(rules(check([photo('a', 21, 0.6)], [], 'A'))).toEqual([])
  })

  it('2.8.7(d), (e): a sign of another catalogue is a false one', () => {
    expect(check([], [sign('s', 'WANG', 10)])).toEqual([{ rule: 'falseObject', article: '2.8.7(f)(8)', id: 's', why: 'notInCatalogue' }])
    expect(check([], [sign('s', 'LETTER_A', 10)], 'A')).toEqual([])
  })

  it('only photos the crew looks for: not turning-point, rejected or undecided ones', () => {
    const away = (over: Partial<PhotoMarker>) => check([photo('a', 21, 0.1, over)]).length
    expect([{ flag: 'pick-turning' }, { flag: 'reject' }, { flag: undefined }].map((over) => away(over as Partial<PhotoMarker>))).toEqual([0, 0, 0])
    // A place put on the map by hand, and a photo that has its number in the answer sheet.
    expect([{ flag: undefined, photoId: undefined }, { flag: undefined, label: '4' }].map((over) => away(over as Partial<PhotoMarker>))).toEqual([1, 1])
  })
})

describe('the signs (LAA art. 2.8.7(e))', () => {
  it('a letter marks a turning point, start or finish and nothing else', () => {
    expect(check([], [sign('e', 'LETTER_E', 20), sign('f', 'LETTER_F', 0, 0.1), sign('k', 'LETTER_K', 60)])).toEqual([])
    expect(check([], [sign('m', 'LETTER_M', 23)])).toEqual([{ rule: 'letterAway', article: '2.8.7(e)', id: 'm', valueM: 3000, limitM: 200 }])
  })

  it('a symbol is looked for along the track and never marks a turning point', () => {
    expect(check([], [sign('h', 'HASH', 20, 0.05)])).toEqual([{ rule: 'symbolAtPoint', article: '2.8.7(e)', id: 'h', point: 'TP 1' }])
  })

  it('Z and N never come in one task, whatever the class', () => {
    const both = [sign('z', 'LETTER_Z', 20), sign('v', 'LETTER_V', 40), sign('n', 'LETTER_N', 60)]
    expect(check([], both, 'A')).toEqual([{ rule: 'lettersZN', article: '2.8.7(e)', ids: ['z', 'n'] }])
    expect(check([], both.slice(0, 2))).toEqual([])
  })

  it('the catalogue has seven letters, without T and X, and nine symbols', () => {
    expect(LAA_LETTERS.map((type) => type.slice(-1))).toEqual(['E', 'F', 'K', 'M', 'N', 'V', 'Z'])
    expect(LAA_SYMBOLS).toHaveLength(9)
    expect(signsOf('ul')).toEqual([...LAA_LETTERS, ...LAA_SYMBOLS])
    expect(new Set(signsOf('ul')).size).toBe(16)
  })

  it('the FAI disciplines offer the same 26 signs as before and start with the same one', () => {
    for (const discipline of ['rally', 'precision'] as const) {
      expect(signsOf(discipline)).toEqual(GROUND_MARKER_TYPES.slice(0, 26))
      expect(signsOf(discipline).some((type) => LAA_ONLY.includes(type))).toBe(false)
      expect(firstSignOf(discipline)).toBe('LETTER_A')
    }
    expect(signsOf('ul')).toContain(firstSignOf('ul'))
  })
})

describe('how many objects class B has (LAA art. 2.8.7(f)(6), (7))', () => {
  // Every 2.1 km, out of reach of the turning points.
  const KMS = Array.from({ length: 30 }, (_, i) => 1 + i * 2.1).filter((km) => km < 59 && !(km >= 19.5 && km < 22) && !(km >= 39.5 && km < 42))
  const photos = (count: number) => KMS.slice(0, count).map((km, i) => photo(`p${i}`, km))

  it('(6): at most 18 objects, of them at most 8 signs; letters and turning-point photos do not count', () => {
    expect(KMS.length).toBeGreaterThanOrEqual(19)
    const marks = [sign('e', 'LETTER_E', 20)], turning = [photo('t', 40, 0, { flag: 'pick-turning' })]
    expect(check([...photos(18), ...turning], marks)).toEqual([])
    expect(check(photos(19))).toEqual([{ rule: 'objectsMax', article: '2.8.7(f)(6)', value: 19, limit: 18 }])
    const signs = (count: number) => KMS.slice(0, count).map((km, i) => sign(`s${i}`, 'THREE_BARS', km))
    expect(check([], signs(8))).toEqual([])
    expect(check([], signs(9))).toEqual([{ rule: 'signsMax', article: '2.8.7(f)(6)', value: 9, limit: 8 }])
  })

  it('(7): at least 2 km from each other, a photo and a sign as well', () => {
    expect(check([photo('a', 10)], [sign('s', 'PI', 11.9)])).toEqual([{ rule: 'apartMin', article: '2.8.7(f)(7)', ids: ['a', 's'], valueM: 1900, limitM: 2000 }])
    expect(check([photo('a', 10), photo('b', 12)])).toEqual([])
  })

  it('class A has neither limit', () => {
    expect(check(KMS.flatMap((km, i) => [photo(`p${i}`, km), photo(`q${i}`, km + 0.3)]).filter(({ lat }) => (lat - 50) / KM < 19), [], 'A')).toEqual([])
  })
})

it('without a course nothing is said about places, the numbers stay', () => {
  const course = buildCourseMatcher(null, UL)
  expect(laaObjectBreaches({ course, photos: [photo('a', 21, 0.3)], signs: [sign('m', 'LETTER_M', 5)] })).toEqual([])
  expect(rules(laaObjectBreaches({ course, photos: [photo('a', 10), photo('b', 10.5)], signs: [] }))).toEqual(['apartMin'])
})
