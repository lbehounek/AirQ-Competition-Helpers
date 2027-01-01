/** The summary on the start page: what is done and which step comes next (2026-12-28). */
import { describe, expect, it } from 'vitest'
import { editorProgress, isEmptyCompetition, mapProgress, nextStep } from '../services/progress'

const marker = (lng: number, lat: number, flag?: string) => ({ id: `m${lng}`, lng, lat, flag })
const line = (coordinates: unknown) => ({ type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates } }] })
const photos = (n: number, prefix = 'p') => ({ photos: Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}` })) })

describe('mapProgress', () => {
  it('counts photos on the map and beside it, without the rejected ones', () => {
    expect(mapProgress({
      geojson: line([[14, 50], [15, 50, 300]]),
      markers: [marker(14, 50), marker(14.5, 50, 'pick-track'), marker(15, 50, 'reject')],
      noGpsPhotos: [{ photoId: 'x' }],
    })).toMatchObject({ hasRoute: true, placed: 2, withoutPosition: 1 })
  })
  it('keeps the shape of the route: a degree east is shorter than a degree north', () => {
    const { sketch } = mapProgress({ geojson: line([[14, 49.5], [15, 50.5]]) })!
    const [[from, to]] = sketch!.lines
    expect(from[1]).toBeCloseTo(1)
    expect(to[1]).toBeCloseTo(0)
    expect(to[0] - from[0]).toBeCloseTo(Math.cos((50 * Math.PI) / 180))
  })
  it('draws a recorded track of any length from a few hundred points', () => {
    const long = Array.from({ length: 200_000 }, (_, i) => [14 + i / 200_000, 50])
    const { sketch } = mapProgress({ geojson: line(long) })!
    expect(sketch!.lines[0].length).toBeLessThanOrEqual(201)
    expect(sketch!.lines[0].at(-1)![0]).toBeCloseTo(1)
  })
  it('has nothing to draw for an empty competition, one point or nonsense', () => {
    for (const session of [{}, { markers: [marker(14, 50)] }, { geojson: line([['a', null], 5]), markers: 'x' }]) {
      expect(mapProgress(session)?.sketch).toBeNull()
    }
    expect(mapProgress(null)).toBeNull()
  })
})

describe('editorProgress', () => {
  it('a cell left without a photo is not counted as one (2026-12-31)', () => {
    const turning = { set1: { photos: [...photos(3, 't').photos, { id: 'none', isPlaceholder: true }] }, set2: photos(0) }
    expect(editorProgress({ mode: 'turningpoint', sets: turning })).toMatchObject({ turning: 3, photoIds: ['t0', 't1', 't2'] })
  })

  it('counts both kinds of sheets whichever is open, and the photos beside them', () => {
    const track = { set1: photos(9), set2: photos(7, 'q') }
    const turning = { set1: photos(8, 't'), set2: photos(0) }
    const stale = { set1: photos(1), set2: photos(0) }
    const candidates = { photos: [{ id: 'c1' }, { id: 'c2', flag: 'reject' }] }
    const expected = { track: 16, turning: 8, waiting: 1 }
    expect(editorProgress({ mode: 'track', sets: track, setsTrack: stale, setsTurning: turning, candidates })).toMatchObject(expected)
    expect(editorProgress({ mode: 'turningpoint', sets: turning, setsTrack: track, setsTurning: stale, candidates })).toMatchObject(expected)
  })
  it('reads a session without the newer fields', () => {
    expect(editorProgress({ sets: { set1: photos(2) } })).toEqual({ track: 2, turning: 0, waiting: 0, photoIds: ['p0', 'p1'] })
    expect(editorProgress('x')).toBeNull()
  })
})

describe('isEmptyCompetition', () => {
  // 2026-12-30: the start page did not know the list of removed photos of the editor, so
  // the last place that held them was replaced without offering to save it.
  it('is not empty while the editor can still return a removed photo', () => {
    const editor = { mode: 'track', sets: { set1: { photos: [] }, set2: { photos: [] } } }
    expect(isEmptyCompetition({ markers: [] }, editor)).toBe(true)
    expect(isEmptyCompetition({ markers: [] }, { ...editor, removedMapPhotos: [] })).toBe(true)
    expect(isEmptyCompetition({ markers: [] }, { ...editor, removedMapPhotos: [{ id: 'p1' }] })).toBe(false)
  })
})

describe('an unfinished drawing of the course (2026-12-30)', () => {
  const drawingDraft = { points: [], legs: [{ line: [[14, 50], [14.2, 50.1]] }, { line: 'damaged' }, null] }
  it('is said, and drawn until there is a course', () => {
    const drawn = mapProgress({ drawingDraft })!
    expect(drawn).toMatchObject({ hasRoute: false, hasDraft: true })
    expect(drawn.sketch!.lines).toHaveLength(1)
    const course = { type: 'LineString', coordinates: [[13, 49], [13.1, 49], [13.2, 49]] }
    const changed = mapProgress({ drawingDraft, geojson: { features: [{ geometry: course }] } })!
    expect(changed).toMatchObject({ hasRoute: true, hasDraft: true })
    expect(changed.sketch!.lines[0]).toHaveLength(3)
  })
  it.each([{}, { drawingDraft: null }])('is not there in %j', (session) => expect(mapProgress(session)!.hasDraft).toBe(false))
})

describe('nextStep', () => {
  const map = (placed: number, withoutPosition = 0) => ({ hasRoute: true, hasDraft: false, placed, withoutPosition, sketch: null })
  const editor = (track: number) => ({ track, turning: 0, waiting: 0, photoIds: [] })
  it.each([
    ['nothing done', map(0), editor(0), 'map'],
    ['a photo still has no position', map(42, 4), editor(0), 'map'],
    ['all photos are placed', map(42), editor(0), 'editor'],
    ['work in the editor has begun', map(42, 4), editor(3), 'editor'],
    ['nothing could be read', null, null, 'map'],
    ['a drawn course waits to be used', { ...map(42), hasDraft: true }, editor(3), 'map'],
  ] as const)('%s', (_name, m, e, step) => expect(nextStep(m, e)).toBe(step))
})
