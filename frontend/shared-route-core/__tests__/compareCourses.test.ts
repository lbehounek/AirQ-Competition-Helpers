// What a changed course means for the work done with the old one (2026-12-30).
//
// The course: SP east 12 NM to TP 1, north 6 to TP 2, west 12 to TP 3, north 6 to TP 4,
// east 12 to FP. Photos lie by their leg and their miles along it.

import type { GeoJSON } from 'geojson'
import { describe, expect, it } from 'vitest'
import {
  appendPoint, EMPTY_DRAWING, insertPoint, movePoint, removePoint, setScenic, type CourseDrawing,
} from '@airq/shared-route-network'
import {
  compareCourses, corridorConfig, hasCourseChanges, renamePatch, type CourseChanges, type CourseComparison, type GroundMarker, type PhotoMarker,
} from '../src'
import { photoNameChanges } from '../src/courseChange/namedPoints'
import { readCourseFile, fixture } from './support/courseMatcher'
import { at, file, line, waypoint, type XY } from './support/crossingCourse'
import { applied, opened, RALLY, type Applied } from './support/drawnCourses'

const PLACES: XY[] = [[0, 0], [12, 0], [12, 6], [0, 6], [0, 12], [12, 12]]
const IDS = ['a', 'b', 'c', 'd', 'e', 'f']
const DRAWING = PLACES.reduce<CourseDrawing>((drawing, p, i) => appendPoint(drawing, { id: IDS[i], at: at(p) }), EMPTY_DRAWING)
const COURSE = applied(DRAWING, null)

const photo = (id: string, p: XY, more: Partial<PhotoMarker> = {}): PhotoMarker =>
  ({ id, photoId: `photo-${id}`, name: `${id}.JPG`, lng: at(p)[0], lat: at(p)[1], flag: 'pick-track', ...more })
const turning = (id: string, name: string, more: Partial<PhotoMarker> = {}) => photo(id, [6, 3], { name, flag: 'pick-turning', ...more })
const sign = (id: string, p: XY): GroundMarker => ({ id, lng: at(p)[0], lat: at(p)[1], type: 'LETTER_A' })

const compare = (after: CourseDrawing | Applied, more: Partial<CourseComparison> = {}, before: Applied = COURSE) =>
  compareCourses({ before, after: 'points' in after ? applied(after, null) : after, rules: RALLY, photos: [], ...more })
const NOTHING: CourseChanges = {
  corridors: { gained: [], lost: [], moved: [] }, renumbered: [], otherLeg: [], outside: [], distances: [], otherSet: [],
  photoNames: [], titles: [], setBreak: null, lostSetBreak: null,
}
/** A new point in the middle of the second leg: TP 2 to TP 4 become TP 3 to TP 5. */
const INSERTED = insertPoint(DRAWING, 2, { id: 'new', at: at([12, 3]) })

describe('without a difference', () => {
  const photos = [photo('A', [8, 0.05], { label: 'A' }), photo('B', [6, 6.1], { label: 'B' }), turning('t', 'tp2.JPG')]
  const asked = { photos, signs: [sign('s', [0, 9])], setBreak: 'TP 2', sheetTitles: ['SP - TP2', 'TP2 - FP'] }
  it('there is nothing to say', () => {
    const changes = compare(DRAWING, asked)
    expect(changes).toEqual({ ...NOTHING, setBreak: 'TP 2' })
    expect(hasCourseChanges(changes)).toBe(false)
  })
  it.each(['RED.kml', 'RED_SC.kml', 'MZB_2026_RED.kml', 'RF_RED.kml', 'RF_2_RED.kml'])('there is nothing to say when %s declares its legs for the first time', name => {
    const start = opened(readCourseFile(fixture(name)))
    expect(compare(applied(start.drawing, start), {}, start)).toEqual(NOTHING)
  })
  it('the answer is the same when asked twice, so two answers can be compared', () => {
    expect(JSON.stringify(compare(INSERTED, asked))).toBe(JSON.stringify(compare(INSERTED, asked)))
  })
})

describe('corridors', () => {
  it('of legs the user changed himself are not listed', () => {
    expect(compare(movePoint(DRAWING, 'c', at([14, 7]))).corridors).toEqual(NOTHING.corridors)
    expect(compare(setScenic(DRAWING, 1, true)).corridors).toEqual(NOTHING.corridors)
    expect(compare(applied(DRAWING, null), {}, applied(setScenic(DRAWING, 1, true), null)).corridors).toEqual(NOTHING.corridors)
  })
  it('that move although nobody touched their leg are listed', () => {
    // A new start: the photos after the old one begin 1 NM behind it instead of 5.
    const { corridors, renumbered } = compare(insertPoint(DRAWING, 0, { id: 'new', at: at([-9, 0]) }))
    expect(corridors).toEqual({ gained: [], lost: [], moved: [{ from: 'TP 1', to: 'TP 2' }] })
    expect(renumbered[0]).toEqual({ from: 'SP', to: 'TP 1' })
    // And the other way round: a leg that starts the course now loses 4 NM of its corridor.
    expect(compare(removePoint(DRAWING, 'a')).corridors).toEqual({ gained: [], lost: [], moved: [{ from: 'SP', to: 'TP 1' }] })
  })
  it('that a leg gains or loses without the user are listed', () => {
    const without = { ...COURSE, route: { ...COURSE.route, leftSegments: dropped(COURSE.route.leftSegments!, 2) } }
    expect(compare(DRAWING, {}, without).corridors).toEqual({ ...NOTHING.corridors, gained: [{ from: 'TP 2', to: 'TP 3' }] })
    expect(compare(without).corridors).toEqual({ ...NOTHING.corridors, lost: [{ from: 'TP 2', to: 'TP 3' }] })
  })
  it('are compared by the names of the points when a file replaces the course', () => {
    // The same course corrected elsewhere: TP 3 is 1 NM further, and the leg after TP 1 is missing.
    const places: XY[] = PLACES.map((p, i) => (i === 3 ? [-1, 6] : p))
    const names = ['SP', 'TP 1', 'TP 2', 'TP 3', 'TP 4', 'FP']
    const other = opened(file(...places.map((p, i) => waypoint(names[i], p)), ...[0, 2, 3, 4].map(i => line(places[i], places[i + 1]))))
    const { corridors, renumbered } = compare({ ...other, drawing: other.drawing })
    expect(corridors).toEqual({ gained: [], lost: [{ from: 'TP 1', to: 'TP 2' }], moved: [{ from: 'TP 2', to: 'TP 3' }, { from: 'TP 3', to: 'TP 4' }] })
    expect(renumbered).toEqual([])
    expect(compareCourses({ before: COURSE, after: { route: other.route, drawing: null }, rules: RALLY, photos: [] }).corridors).toEqual(corridors)
  })
  it('of a leg between two points that were not neighbours are not listed', () => {
    const places = PLACES.filter((_, i) => i !== 2)
    const names = ['SP', 'TP 1', 'TP 3', 'TP 4', 'FP']
    const other = opened(file(...places.map((p, i) => waypoint(names[i], p)), ...places.slice(1).map((p, i) => line(places[i], p))))
    expect(compare(other).corridors).toEqual(NOTHING.corridors)
  })
})
const dropped = (collection: GeoJSON, index: number): GeoJSON =>
  (collection.type === 'FeatureCollection' ? { ...collection, features: collection.features.filter((_, i) => i !== index) } : collection)

describe('renumbered points', () => {
  it('are named in the order of flight', () => {
    expect(compare(INSERTED).renumbered).toEqual([{ from: 'TP 2', to: 'TP 3' }, { from: 'TP 3', to: 'TP 4' }, { from: 'TP 4', to: 'TP 5' }])
  })
  it('do not include a removed one', () => {
    expect(compare(removePoint(DRAWING, 'c')).renumbered).toEqual([{ from: 'TP 3', to: 'TP 2' }, { from: 'TP 4', to: 'TP 3' }])
  })
})

describe('photos and signs', () => {
  const photos = [photo('A', [12.05, 2], { label: 'A' }), photo('B', [12.05, 4.5], { label: 'B' }), photo('C', [6, 6.1], { label: 'C' })]
  it('behind a new point belong to another leg', () => {
    // B was 4.5 NM behind TP 1 and is 1.5 NM behind the new TP 2. C keeps its leg, which has another name.
    const { otherLeg, distances, outside } = compare(INSERTED, { photos })
    expect(otherLeg).toEqual([{ kind: 'photo', id: 'B', from: 'TP 1', to: 'TP 2' }])
    expect(distances).toEqual([{ kind: 'photo', id: 'B', from: 4.5, to: 1.5 }])
    expect(outside).toEqual([])
  })
  it('that are outside the corridor now are listed, those that were outside before are not', () => {
    const drawing = movePoint(DRAWING, 'c', at([12.6, 6])) // the second leg turns away by up to 0.6 NM
    const more = [...photos, photo('D', [11, 4], { label: 'D' })]
    expect(compare(drawing, { photos: more }).outside).toEqual([{ kind: 'photo', id: 'B', leg: { from: 'TP 1', to: 'TP 2' } }])
  })
  // 2026-12-31: only photos with a letter or chosen for the track were looked at, so two photos
  // just put on the map fell out of the corridor and the summary did not mention them.
  it('that are outside the corridor now are listed also without a letter and before they are chosen', () => {
    const place: XY = [12.05, 4.5]
    const moved = movePoint(insertPoint(DRAWING, 1, { id: 'new', at: at([6, 0]) }), 'c', at([12.6, 6]))
    const { outside, otherLeg } = compare(moved, {
      photos: [
        photo('chosen', place), photo('candidate', place, { flag: undefined }), photo('pin', place, { flag: undefined, photoId: undefined }),
        photo('lettered', place, { flag: undefined, label: 'A' }), photo('rejected', place, { flag: 'reject' }), turning('tp', 'tp1.JPG', { lng: at(place)[0], lat: at(place)[1] }),
      ],
      signs: [sign('s', place)],
    })
    // The leg is named as in the new course, where TP 1 is TP 2.
    const leg = { from: 'TP 2', to: 'TP 3' }
    expect(outside).toEqual([
      ...['chosen', 'candidate', 'pin', 'lettered'].map(id => ({ kind: 'photo', id, leg })), { kind: 'sign', id: 's', leg },
    ])
    expect(otherLeg).toEqual([])
  })
  it('in the first mile after a moved point are outside', () => {
    const near = photo('A', [10.5, 6], { label: 'A' }) // 1.5 NM behind TP 2, then 0.9
    expect(compare(movePoint(DRAWING, 'c', at([11.4, 6])), { photos: [near] }).outside).toMatchObject([{ kind: 'photo', id: 'A' }])
  })
  it('beyond a point that moved back are outside', () => {
    const last = photo('A', [11.95, 12], { label: 'A' }) // just before FP, then 185 m behind it
    expect(compare(movePoint(DRAWING, 'f', at([11.85, 12])), { photos: [last] }).outside).toMatchObject([{ kind: 'photo', id: 'A' }])
  })
  it('beside a leg that only lost its corridor are not outside', () => {
    expect(compare(setScenic(DRAWING, 1, true), { photos })).toEqual(NOTHING)
  })
  it('on the outside of a bend are inside, although the drawn corridor misses them', () => {
    const bent = applied({ ...DRAWING, legs: DRAWING.legs.map((leg, i) => (i === 1 ? { ...leg, line: [at([12, 0]), at([13.5, 3]), at([12, 6])] } : leg)) }, null)
    const outer = photo('A', [13.64, 3], { label: 'A' }) // 260 m from the bend, on its outer side
    expect(compare(bent, { photos: [outer] }, bent).outside).toEqual([])
    expect(compare(DRAWING, { photos: [outer] }, bent).outside).toMatchObject([{ kind: 'photo', id: 'A' }])
  })
  it('get another distance also when only the start of their leg moved', () => {
    const changes = compare(movePoint(DRAWING, 'b', at([12, 0.5])), { photos: [photos[1]], signs: [sign('s', [12, 4])] })
    expect(changes.otherLeg).toEqual([])
    expect(changes.distances).toEqual([{ kind: 'photo', id: 'B', from: 4.5, to: 4 }, { kind: 'sign', id: 's', from: 4, to: 3.5 }])
  })
  it('without a letter have no printed distance, and mere candidates count for no leg', () => {
    const place: XY = [12.05, 4.5]
    const { otherLeg, distances } = compare(INSERTED, { photos: [
      photo('plain', place), photo('candidate', place, { flag: undefined }), photo('rejected', place, { flag: 'reject', label: 'A' }),
      photo('marker', place, { photoId: undefined, flag: undefined, label: 'B' }),
    ] })
    expect(otherLeg.map(({ id }) => id)).toEqual(['plain', 'marker'])
    expect(distances.map(({ id }) => id)).toEqual(['marker'])
  })
  it('of a turning point are never mentioned by their place', () => {
    // The place is on a leg that changes in every way; the name says a point nothing happened to.
    const { photoNames, ...changes } = compare(INSERTED, { photos: [turning('t', 'tp1.JPG', { lng: at([12.05, 4.5])[0], lat: at([12.05, 4.5])[1], label: 'A' })] })
    expect(photoNames).toEqual([])
    expect([changes.otherLeg, changes.outside, changes.distances, changes.otherSet]).toEqual([[], [], [], []])
  })
  it('of precision count as beside the track also on it, but not on its right', () => {
    const rules = corridorConfig('precision', false)
    const [before, after] = [DRAWING, movePoint(DRAWING, 'c', at([11.9, 6]))].map(d => applied(d, null, rules))
    const on = photo('on', [12 + 0.5 / 1852, 3], { label: 'A' }) // on the track but for half a metre, then 90 m right of it
    expect(compareCourses({ before, after, rules, photos: [on] }).outside).toMatchObject([{ kind: 'photo', id: 'on' }])
    expect(compareCourses({ before: after, after: before, rules, photos: [on] }).outside).toEqual([])
  })
})

describe('the split into sets', () => {
  const photos = [photo('A', [12.05, 4.5], { label: 'A' }), photo('B', [6, 6.1], { label: 'B' })]
  it('follows its point under the new name', () => {
    expect(compare(INSERTED, { photos, setBreak: 'TP 2' })).toMatchObject({ setBreak: 'TP 3', lostSetBreak: null, otherSet: [] })
  })
  it('sends a photo elsewhere when its leg starts in another point', () => {
    // C lies 1.5 NM from both legs that meet in TP 2, a little nearer to the first. TP 2 moves south.
    const changes = compare(movePoint(DRAWING, 'c', at([12, 4])), { photos: [photos[1], photo('C', [10.5, 4.4], { label: 'C' })], setBreak: 'TP 2' })
    expect(changes.otherSet).toEqual([{ id: 'C', photoId: 'photo-C', from: 'set1', to: 'set2' }])
  })
  it.each<[string, CourseDrawing]>([
    ['is gone', removePoint(DRAWING, 'b')],
    ['is the start now', removePoint(DRAWING, 'a')],
  ])('has to be chosen again when its point %s', (_name, after) => {
    const changes = compare(after, { photos, setBreak: 'TP 1' })
    expect(changes).toMatchObject({ setBreak: null, lostSetBreak: 'TP 1', otherSet: [] })
    expect(hasCourseChanges({ ...NOTHING, lostSetBreak: 'TP 1' })).toBe(true)
  })
  it('has to be chosen again when its point is the finish now', () => {
    expect(compare(removePoint(DRAWING, 'f'), { setBreak: 'TP 4' })).toMatchObject({ setBreak: null, lostSetBreak: 'TP 4' })
  })
  it('stays off when it was off, or named a point the course did not have', () => {
    for (const setBreak of [null, undefined, 'TP 9']) expect(compare(INSERTED, { photos, setBreak })).toMatchObject({ setBreak: null, lostSetBreak: null, otherSet: [] })
  })
  it('takes a turning-point photo along only when it is renamed', () => {
    const asked = { photos: [turning('t', 'tp2.JPG')], setBreak: 'TP 2' }
    expect(compare(INSERTED, asked).otherSet).toEqual([{ id: 't', photoId: 'photo-t', from: 'set2', to: 'set1' }])
    expect(compare(INSERTED, { ...asked, renamePhotos: true }).otherSet).toEqual([])
  })
})

describe('photo names', () => {
  it('that mean another point now are listed with the name that keeps them', () => {
    const photos = [turning('1', 'tp1.JPG'), turning('2', 'tp2.JPG'), turning('4', 'x.JPG', { displayName: 'TP 04 - church' }), turning('n', 'DSC_0004.JPG')]
    const { photoNames } = compare(INSERTED, { photos })
    expect(photoNames).toEqual([
      { photoId: 'photo-2', from: 'tp2.JPG', point: 'TP 2', now: 'TP 2', to: 'tp3.JPG' },
      { photoId: 'photo-4', from: 'TP 04 - church', point: 'TP 4', now: 'TP 4', to: 'TP 05 - church' },
    ])
    expect(renamePatch(photoNames)).toEqual({ 'photo-2': { from: 'tp2.JPG', to: 'tp3.JPG' }, 'photo-4': { from: 'TP 04 - church', to: 'TP 05 - church' } })
  })
  it('are read of photos without a position and not yet sorted ones, but not of the others', () => {
    const photos = [turning('open', 'tp3.JPG', { flag: undefined }), turning('track', 'tp3.JPG', { flag: 'pick-track' }), turning('no', 'tp3.JPG', { flag: 'reject' }), turning('mark', 'tp3.JPG', { photoId: undefined })]
    const { photoNames } = compare(INSERTED, { photos, noGpsPhotos: [{ photoId: 'tray', filename: 'TP3.JPG' }] })
    expect(photoNames.map(({ photoId, to }) => [photoId, to])).toEqual([['photo-open', 'tp4.JPG'], ['tray', 'TP4.JPG']])
  })
  it('of a removed point have no new name', () => {
    expect(compare(removePoint(DRAWING, 'c'), { photos: [turning('2', 'tp2.JPG'), turning('4', 'tp4.JPG')] }).photoNames).toEqual([
      { photoId: 'photo-2', from: 'tp2.JPG', point: 'TP 2', now: 'TP 2', to: null },
      { photoId: 'photo-4', from: 'tp4.JPG', point: 'TP 4', now: null, to: 'tp3.JPG' },
    ])
  })
  it('are not offered a name that would not say the point', () => {
    // Two points share the number now, so "cp 2" would be neither.
    const [before, after] = [{ names: ['SP', 'CP 1'], keys: ['s', 'x'] }, { names: ['SP', 'CP 2 A', 'CP 2 B'], keys: ['s', 'x', 'y'] }]
    expect(photoNameChanges([turning('1', 'cp1.JPG')], [], before, after)).toEqual([{ photoId: 'photo-1', from: 'cp1.JPG', point: 'CP 1', now: null, to: null }])
  })
  it('follow a start that becomes a turning point, and the other way round', () => {
    const photos = [turning('s', 'sp.JPG'), turning('1', 'tp 1 (2).JPG')]
    expect(compare(insertPoint(DRAWING, 0, { id: 'new', at: at([-9, 0]) }), { photos }).photoNames.map(({ to }) => to)).toEqual(['TP 1.JPG', 'tp 2 (2).JPG'])
    expect(compare(removePoint(DRAWING, 'a'), { photos }).photoNames.map(({ now, to }) => [now, to])).toEqual([['SP', null], ['TP 1', 'SP (2).JPG']])
  })
})

describe('sheet titles', () => {
  it('that name a renumbered or removed point are listed, whatever they look like', () => {
    const sheetTitles = ['SP - TP1', 'SP - TP2', 'TP 2 – FP', 'TPX - FP', 'Okolo tp4 a TP3', 'OTP2 a TP22']
    expect(compare(INSERTED, { sheetTitles }).titles).toEqual([
      { title: 'SP - TP2', mention: 'TP2', now: 'TP 3' }, { title: 'TP 2 – FP', mention: 'TP 2', now: 'TP 3' },
      { title: 'Okolo tp4 a TP3', mention: 'tp4', now: 'TP 5' }, { title: 'Okolo tp4 a TP3', mention: 'TP3', now: 'TP 4' },
    ])
    expect(compare(removePoint(DRAWING, 'c'), { sheetTitles: ['SP - TP2'] }).titles).toEqual([{ title: 'SP - TP2', mention: 'TP2', now: null }])
  })
  it('of a course with CP names are read by the label the editor prints', () => {
    const before = { ...DRAWING, points: DRAWING.points.map((p, i) => ({ ...p, name: ['SP', 'CP 1', 'CP 2', 'CP 3', 'CP 4', 'FP'][i] })) }
    const after = insertPoint(before, 2, { id: 'new', at: at([12, 3]) })
    expect(compare(after, { sheetTitles: ['SP - TP2', 'CP1 - CP3'] }, applied(before, null)).titles).toEqual([
      { title: 'SP - TP2', mention: 'TP2', now: 'CP 3' }, { title: 'CP1 - CP3', mention: 'CP3', now: 'CP 4' },
    ])
  })
})

it('every finding alone opens the summary', () => {
  const placed = { kind: 'photo', id: 'A' } as const
  const leg = { from: 'SP', to: 'TP 1' }
  const each: Partial<CourseChanges>[] = [
    { corridors: { ...NOTHING.corridors, gained: [leg] } }, { corridors: { ...NOTHING.corridors, lost: [leg] } }, { corridors: { ...NOTHING.corridors, moved: [leg] } },
    { renumbered: [leg] }, { otherLeg: [{ ...placed, from: null, to: null }] }, { outside: [{ ...placed, leg: null }] }, { distances: [{ ...placed, from: 1, to: 2 }] },
    { otherSet: [{ id: 'A', photoId: 'p', from: null, to: null }] }, { photoNames: [{ photoId: 'p', from: 'tp1', point: 'TP 1', now: null, to: null }] },
    { titles: [{ title: 'x', mention: 'TP1', now: null }] }, { lostSetBreak: 'TP 1' },
  ]
  expect(each.map(change => hasCourseChanges({ ...NOTHING, ...change }))).toEqual(each.map(() => true))
  expect(hasCourseChanges({ ...NOTHING, setBreak: 'TP 3' })).toBe(false)
})
