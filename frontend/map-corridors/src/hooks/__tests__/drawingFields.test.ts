import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NoGpsPhoto, PhotoMarker } from '@airq/shared-route-core'
import { appendPoint, courseChecksum, drawingToGeojson, EMPTY_DRAWING, settled, type CourseDrawing } from '@airq/shared-route-network'
import { drawingOfCourse, isBlankDrawing, isDraftOutdated, restoreDrawings, withDrawings, type DrawingFields } from '../drawingFields'
import { applyPhotoRenames, reverseRenames } from '../useCorridorSessionOPFS'

const drawn = (...places: [number, number][]): CourseDrawing =>
  places.reduce((made, at, i) => appendPoint(made, { id: `p${i}`, at }), EMPTY_DRAWING)
const FIRST = drawn([14, 50], [14.1, 50.1], [14.2, 50])
const OTHER = drawn([15, 50], [15.1, 50.1], [15.2, 50])
const courseOf = (drawing: CourseDrawing) => drawingToGeojson(settled(drawing)!, null).geojson
const applied = (drawing: CourseDrawing) => ({ ...drawing, course: courseChecksum(courseOf(drawing)) })

let warn: ReturnType<typeof vi.spyOn>
beforeEach(() => { warn = vi.spyOn(console, 'warn').mockImplementation(() => {}) })
afterEach(() => { vi.restoreAllMocks() })

describe('restoring the drawings of a stored session', () => {
  it('gives back a drawing of this course, and any draft', () => {
    const record = { geojson: courseOf(FIRST), drawing: applied(FIRST), drawingDraft: OTHER }
    expect(restoreDrawings(JSON.parse(JSON.stringify(record)))).toEqual({ drawing: applied(FIRST), drawingDraft: OTHER })
    expect(warn).not.toHaveBeenCalled()
  })

  it.each([
    ['of another course', { geojson: courseOf(OTHER), drawing: applied(FIRST) }],
    ['without a checksum', { geojson: courseOf(FIRST), drawing: FIRST }],
    ['beside no course', { geojson: null, drawing: applied(FIRST) }],
    ['with a leg missing', { geojson: courseOf(FIRST), drawing: { ...applied(FIRST), legs: [] } }],
    ['that is a text', { geojson: courseOf(FIRST), drawing: 'x' }],
  ])('ignores a drawing %s and says so once, without anything of the course', (_name, record) => {
    expect(restoreDrawings(record).drawing).toBeNull()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls[0]).toHaveLength(1)
    expect(warn.mock.calls[0][0]).not.toMatch(/14|15|50/)
  })

  it('a damaged drawing does not take the draft along, nor the other way round', () => {
    const geojson = courseOf(FIRST)
    expect(restoreDrawings({ geojson, drawing: {}, drawingDraft: OTHER })).toEqual({ drawing: null, drawingDraft: OTHER })
    expect(restoreDrawings({ geojson, drawing: applied(FIRST), drawingDraft: {} })).toEqual({ drawing: applied(FIRST), drawingDraft: null })
  })

  it('a session without them is not even mentioned', () => {
    expect(restoreDrawings({ geojson: courseOf(FIRST) })).toEqual({ drawing: null, drawingDraft: null })
    expect(warn).not.toHaveBeenCalled()
  })
})

it('no drawing leaves no field behind', () => {
  const session: DrawingFields & { markers: never[] } = { markers: [] }
  expect(Object.keys(withDrawings(session, { drawing: null, drawingDraft: undefined }))).toEqual(['markers'])
  const both = withDrawings(session, { drawing: FIRST, drawingDraft: OTHER })
  expect(both).toEqual({ markers: [], drawing: FIRST, drawingDraft: OTHER })
  expect(Object.keys(withDrawings(both, { drawingDraft: OTHER }))).toEqual(['markers', 'drawingDraft'])
})

it('a draft is outdated when the course is not the one it was begun with', () => {
  const geojson = courseOf(FIRST)
  expect(isDraftOutdated(courseChecksum(geojson), geojson)).toBe(false)
  expect(isDraftOutdated(courseChecksum(geojson), courseOf(OTHER))).toBe(true)
  expect(isDraftOutdated(courseChecksum(geojson), null)).toBe(true)
  // Begun on an empty map: outdated as soon as there is any course.
  expect(isDraftOutdated(null, null)).toBe(false)
  expect(isDraftOutdated(null, geojson)).toBe(true)
})

it('blank is only a drawing in which nothing was done', () => {
  expect(isBlankDrawing(EMPTY_DRAWING)).toBe(true)
  expect(isBlankDrawing(drawn([14, 50]))).toBe(false)
  expect(isBlankDrawing({ ...EMPTY_DRAWING, rules: { kind: 'fai', discipline: 'rally' } })).toBe(false)
  // All points of a course removed: that is a decision of the user.
  expect(isBlankDrawing({ ...EMPTY_DRAWING, course: 'abc' })).toBe(false)
})

it('a drawing gets the checksum of the course that is stored with it', () => {
  const geojson = courseOf(OTHER)
  expect(drawingOfCourse(applied(FIRST), geojson)).toEqual({ ...FIRST, course: courseChecksum(geojson) })
  expect(drawingOfCourse(FIRST, null)).toBeNull()
  expect(drawingOfCourse(undefined, geojson)).toBeNull()
})

describe('renaming the photos of points that have other numbers now', () => {
  const marker = (photoId: string, displayName?: string): PhotoMarker =>
    ({ id: `m-${photoId}`, photoId, lng: 14, lat: 50, name: `${photoId}.jpg`, ...(displayName ? { displayName } : {}) })
  const waiting = (photoId: string, displayName?: string): NoGpsPhoto =>
    ({ photoId, filename: `${photoId}.jpg`, ...(displayName ? { displayName } : {}) })
  const namesOf = ({ markers, noGpsPhotos }: { markers: readonly PhotoMarker[]; noGpsPhotos: readonly NoGpsPhoto[] }) =>
    [...markers, ...noGpsPhotos].map((p) => p.displayName ?? null)

  it('shifts names that follow each other, on the map and in the tray', () => {
    const session = { markers: [marker('a', 'tp4'), marker('b', 'tp5')], noGpsPhotos: [waiting('c', 'tp6')] }
    const result = applyPhotoRenames(session, { a: { from: 'tp4', to: 'tp5' }, b: { from: 'tp5', to: 'tp6' }, c: { from: 'tp6', to: 'tp7' } })
    expect(namesOf(result)).toEqual(['tp5', 'tp6', 'tp7'])
    expect(result.markers.map((m) => m.name)).toEqual(['a.jpg', 'b.jpg'])
    expect(namesOf(applyPhotoRenames(result, reverseRenames(result.applied)))).toEqual(['tp4', 'tp5', 'tp6'])
  })

  it('leaves alone what was renamed or deleted since, and what nobody asked for', () => {
    const session = { markers: [marker('a', 'kostel'), marker('b', 'tp5')], noGpsPhotos: [] }
    const result = applyPhotoRenames(session, { a: { from: 'tp4', to: 'tp5' }, gone: { from: 'tp6', to: 'tp7' } })
    expect(result.markers).toBe(session.markers)
    expect(result.applied).toEqual({})
  })

  it('takes back only what it did, not a name the user gave himself', () => {
    // He called the photo tp5 while the question was open. The undo must not make it tp4.
    const session = { markers: [marker('a', 'tp5'), marker('b', 'tp4')], noGpsPhotos: [] }
    const result = applyPhotoRenames(session, { a: { from: 'tp4', to: 'tp5' }, b: { from: 'tp4', to: 'tp5' } })
    expect(Object.keys(result.applied)).toEqual(['b'])
    expect(namesOf(applyPhotoRenames(result, reverseRenames(result.applied)))).toEqual(['tp5', 'tp4'])
  })

  it('compares with the file name of a photo without another name, and gives it back', () => {
    const session = { markers: [marker('tp4')], noGpsPhotos: [] }
    const result = applyPhotoRenames(session, { tp4: { from: 'tp4.jpg', to: ' tp5.jpg ' } })
    expect(result.applied).toEqual({ tp4: { from: 'tp4.jpg', to: 'tp5.jpg' } })
    expect(namesOf(result)).toEqual(['tp5.jpg'])
    expect(applyPhotoRenames(result, reverseRenames(result.applied)).markers[0].displayName).toBeUndefined()
  })
})
