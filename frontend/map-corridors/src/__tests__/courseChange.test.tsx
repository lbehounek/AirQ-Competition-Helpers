/**
 * Changing and replacing the course of a competition (2026-12-30): what the user is asked,
 * what is stored, and the way back. The real App, storage in memory, translations and the
 * whole computation run here. Replaced are the two maps, whose callbacks the tests call, the
 * photo panel, and the decoding of image files.
 */
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  chooseWay, declaredLegs, insertPoint, keepAllStraight, keepStraight, movePoint, pointNames, removePoint, settled, type CourseDrawing, type LngLat, type SettledDrawing,
} from '@airq/shared-route-network'
import type { DrawingModeProps } from '../drawing'
import type { MapProviderView } from '../map/MapProviderView'
import type { PhotoListPanel } from '../components/PhotoListPanel'

const latest: { map?: Parameters<typeof MapProviderView>[0]; panel?: Parameters<typeof PhotoListPanel>[0]; drawing?: DrawingModeProps } = {}
vi.mock('../drawing', () => ({ DrawingMode: (props: DrawingModeProps) => { latest.drawing = props; return <div data-testid="drawing" /> } }))
vi.mock('../map/MapProviderView', () => ({ MapProviderView: (props: Parameters<typeof MapProviderView>[0]) => { latest.map = props; return <div data-testid="photo-map" /> } }))
vi.mock('../components/PhotoListPanel', () => ({ PhotoListPanel: (props: Parameters<typeof PhotoListPanel>[0]) => { latest.panel = props; return null } }))
vi.mock('../components/NoGpsTray', () => ({ NoGpsTray: () => null }))
vi.mock('../onboarding/mapCorridorsTour', () => ({ startMapCorridorsTour: () => {}, markTourSeen: () => {}, scheduleAutoStartTour: () => () => {} }))
/** Holds the import of photos while it is set. */
const importing = vi.hoisted(() => ({ held: null as Promise<void> | null }))
vi.mock('../photoImport/importPhotoFiles', () => ({
  importPhotoFiles: async (files: File[]) => (await importing.held, {
    ok: files.map((file) => ({
      photoId: `pm-${file.name}`, file, thumbnail: new Blob(['thumb']), contentHash: `hash-${file.name}`,
      exif: { capturedAt: { lng: 14, lat: 50 } },
    })),
    failed: [],
  }),
}))
const track = vi.hoisted(() => vi.fn())
vi.mock('@airq/shared-usage', async (original) => ({ ...await original<object>(), track }))

import { competitionTab } from '@airq/shared-storage'
import {
  asked, button, choose, click, editorText, fixture, isAsking, kmlFile, openApp, photo, putCompetition, putEditor, setUpDisk, settle,
  storedOriginal, storedPicks, storedSession, storedText, tearDownDisk, whenFileIsOpened,
} from './support/courseApp'

configure({ asyncUtilTimeout: 8000 })
vi.setConfig({ testTimeout: 40_000 })

beforeEach(() => setUpDisk())
afterEach(() => {
  cleanup()
  tearDownDisk()
  track.mockReset()
  importing.held = null
  for (const key of Object.keys(latest)) delete latest[key as keyof typeof latest]
})

const RED = fixture('RED.kml')
/** A drawing of three points that nothing was made of yet. */
const DRAFT = settled(keepAllStraight(([[15, 50], [15.2, 50.1], [15.4, 50.1]] as LngLat[]).reduce<CourseDrawing>(
  (drawing, at, i) => insertPoint(drawing, i, { id: `d${i}`, at }),
  { version: 1, course: null, points: [], legs: [], rules: null, dataVersion: null },
)))!

/** By the button in the tools; an unfinished drawing has another one in its banner. */
const openDrawing = async () => {
  await act(async () => { fireEvent.click(document.querySelector('[data-tour="draw"]')!) })
  await screen.findByTestId('drawing')
  return latest.drawing!
}
/** Press "use" in the drawing. The promise is that of the button there. */
const use = async (drawing: CourseDrawing) => {
  let outcome: 'pending' | 'done' | 'failed' = 'pending'
  await act(async () => {
    void (latest.drawing!.onApply(settled(drawing)!) as Promise<void>).then(() => { outcome = 'done' }, () => { outcome = 'failed' })
  })
  await settle()
  return () => outcome
}
/** Move a point by a part of a degree and keep both legs of it straight. */
const moved = (drawing: CourseDrawing, index: number, by: number): SettledDrawing => {
  const { id, at: [lng, lat] } = drawing.points[index]
  return settled([index - 1, index].filter((leg) => leg >= 0 && leg < drawing.legs.length)
    .reduce(keepStraight, movePoint(drawing, id, [lng + by, lat])))!
}
/** Another point halfway in a leg, both halves straight. */
const withPointIn = (drawing: CourseDrawing, leg: number): SettledDrawing => {
  const [a, b] = [drawing.points[leg].at, drawing.points[leg + 1].at]
  const made = insertPoint(drawing, leg + 1, { id: 'new', at: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] })
  return settled([leg, leg + 1].reduce(keepStraight, made))!
}
const namesOf = ({ geojson }: { geojson?: unknown }) =>
  (geojson as { features: { geometry: { type: string }; properties?: { name?: string } }[] }).features
    .filter(({ geometry }) => geometry.type === 'Point').map(({ properties }) => properties?.name)
const pointAt = async (index: number) => (await openDrawing()).initial.points[index].at
const confirm = async () => {
  await click(/^(Použít změnu|Nahradit trať|Vrátit trať)$/)
  await settle()
}

describe('a course from a file, opened for editing', () => {
  it.each(['RED.kml', 'RED_SC.kml', 'MZB_2026_RED.kml', 'RF_RED.kml'])('%s: using it without a change writes nothing', async (name) => {
    await putCompetition(fixture(name))
    await openApp()
    const { initial } = await openDrawing()
    expect(initial.points.length).toBeGreaterThan(5)
    const before = await storedText()
    // A leg the file has no track for has to be decided first; nothing can be used before.
    if (!settled(initial)) return expect(name).toBe('MZB_2026_RED.kml')
    const outcome = await use(initial)
    expect(outcome()).toBe('done')
    expect(isAsking()).toBe(false)
    expect(await storedText()).toBe(before)
    // Closed, with the same map as before and nothing to take back.
    expect(screen.getByTestId('photo-map')).toBeInTheDocument()
    expect(screen.queryByTestId('course-undo')).toBeNull()
  })

  it.each(['RED.kml', 'RED_SC.kml', 'MZB_2026_RED.kml'])('%s: one moved point keeps the names, the other points and the legs nobody touched', async (name) => {
    await putCompetition(fixture(name))
    await openApp()
    const { initial } = await openDrawing()
    const all = keepOpen(initial)
    await use(moved(all, 2, 0.01))
    // The first change of a file: its lines and styles will not be in the export any more.
    expect((await asked()).at(-1) ?? '').toBeTruthy()
    expect((await asked()).join()).toContain('styly a poznámky z původního souboru')
    await confirm()

    const now = await storedSession()
    expect(now.drawing!.points.map(({ id }) => id)).toEqual(initial.points.map(({ id }) => id))
    expect(pointNames(now.drawing!)).toEqual(pointNames(initial))
    expect([...namesOf(now)].sort()).toEqual([...namesOf({ geojson: await originalPoints(name) })].sort())
    const legs = declaredLegs(now.geojson!).map(({ line }) => line)
    initial.legs.forEach(({ line, state }, i) => { if (i !== 1 && i !== 2 && state === 'done') expect(legs[i]).toEqual(line) })
    expect(await storedOriginal()).toBeNull()
  })

  /** Legs without a track of their own, decided as straight. */
  const keepOpen = (drawing: CourseDrawing) => drawing.legs.reduce((made, { state }, i) => (state === 'done' ? made : keepStraight(made, i)), drawing)
  const originalPoints = async (name: string) => {
    const { parseTextToGeoJSON } = await import('../parsers/detect')
    return parseTextToGeoJSON(fixture(name), name)
  }

  it('goes back exactly, with the original file, and forth again', async () => {
    await putCompetition(RED)
    await openApp()
    const before = await storedSession()
    await use(moved((await openDrawing()).initial, 2, 0.01))
    await confirm()
    const changed = await storedSession()
    expect(screen.getByTestId('course-undo')).toHaveTextContent('Už vytištěné listy a PDF neplatí.')

    await click(/Vrátit předchozí trať/)
    await settle()
    expect(isAsking()).toBe(false)
    const back = await storedSession()
    expect(back.geojson).toEqual(before.geojson)
    expect(back.leftSegments).toEqual(before.leftSegments)
    expect(back.drawing ?? null).toBeNull()
    expect(await storedOriginal()).toBe(RED)

    await click(/Vrátit změnu/)
    await settle()
    expect((await storedSession()).geojson).toEqual(changed.geojson)
    expect((await storedSession()).drawing).toEqual(changed.drawing)
  })

  it('keeps new rules without touching the course or its file', async () => {
    await putCompetition(RED)
    await openApp()
    const before = await storedSession(), { initial } = await openDrawing()
    await use({ ...initial, rules: { kind: 'fai', discipline: 'rally' } as SettledDrawing['rules'] })
    const now = await storedSession()
    expect(now.drawing!.rules).toEqual({ kind: 'fai', discipline: 'rally' })
    expect(now.geojson).toEqual(before.geojson)
    expect(await storedOriginal()).toBe(RED)
    expect(screen.queryByTestId('course-undo')).toBeNull()
  })

  /** A drawn course with no leg marked as chosen, opened for editing. */
  const openDrawn = async () => {
    await putCompetition(null, { drawingDraft: DRAFT })
    await openApp()
    await openDrawing()
    await use({ ...DRAFT, legs: DRAFT.legs.map(({ chosen: _, ...leg }) => leg) } as SettledDrawing)
    return openDrawing()
  }
  const STRAIGHT = { along: 'straight', points: [] } as const

  // Found by a review on 2026-12-31: the choice was forgotten, and a suggestion could replace the leg later.
  it('keeps that a leg was chosen, at once and without an unfinished change', async () => {
    const { initial, onDraft, onClose } = await openDrawn(), before = await storedSession()
    const chosen = chooseWay(initial, 1, STRAIGHT)
    await act(async () => { expect(await onDraft(chosen)).toBe(true) })
    const now = await storedSession()
    expect(now.drawing!.legs.map((leg) => leg.chosen)).toEqual([undefined, true])
    expect(now.drawingDraft).toBeUndefined()
    expect(now.geojson).toEqual(before.geojson)

    // A step and its undo leave the choice where it is, and no unfinished change either.
    await act(async () => { await onDraft(moved(chosen, 2, 0.01)) })
    expect((await storedSession()).drawingDraft).toBeDefined()
    await act(async () => { await onDraft(chosen) })
    expect((await storedSession()).drawingDraft).toBeUndefined()
    await act(async () => { onClose() })
    expect(screen.queryByTestId('course-draft')).toBeNull()
    expect((await openDrawing()).initial.legs[1].chosen).toBe(true)
  })
  it('keeps the choice also when the drawing is used right after it', async () => {
    const { initial } = await openDrawn()
    expect((await use(chooseWay(initial, 1, STRAIGHT)))()).toBe('done')
    const now = await storedSession()
    expect(now.drawing?.legs[1].chosen).toBe(true)
    expect(now.drawingDraft).toBeUndefined()
  })
  it('writes nothing for a leg of the file, which no suggestion replaces anyway', async () => {
    await putCompetition(RED)
    await openApp()
    const before = await storedText(), { initial, onDraft } = await openDrawing(), { along, line } = initial.legs[1]
    await act(async () => { await onDraft(chooseWay(initial, 1, { along, points: line })) })
    await act(async () => { await onDraft(chooseWay(initial, 1, STRAIGHT)) })
    expect(JSON.parse((await storedText())!).drawing).toBeUndefined()
    expect(await storedText()).toBe(before)
  })

  // Found by a review on 2026-12-31: one failed read of the file took it away for good, and a
  // failed write of it was not said while the drawing closed.
  it.each(['read', 'written'] as const)('keeps new rules and the file also when the file cannot be %s just now', async (what) => {
    await putCompetition(RED)
    await openApp()
    const { initial } = await openDrawing(), before = await storedSession()
    let isBroken = true
    whenFileIsOpened((name, isWriting) => {
      if (isBroken && name.startsWith('original-kml') && (what === 'read' || isWriting)) throw new DOMException('busy', 'NotReadableError')
    })
    expect((await use({ ...initial, rules: { kind: 'fai', discipline: 'rally' } as SettledDrawing['rules'] }))()).toBe('done')
    isBroken = false
    const now = await storedSession()
    expect(now.drawing?.rules).toEqual({ kind: 'fai', discipline: 'rally' })
    expect(now.originalKmlFile).toBe(before.originalKmlFile)
    expect(await storedOriginal()).toBe(RED)
  })

  it('is drawn anew over the old line when it has no start', async () => {
    const line = `<kml xmlns="http://www.opengis.net/kml/2.2"><Document><Placemark><LineString><coordinates>15,50 15.2,50.1 15.4,50.1</coordinates></LineString></Placemark></Document></kml>`
    await putCompetition(line)
    await openApp()
    const { initial, behind } = await openDrawing()
    expect(initial.points).toEqual([])
    expect(initial.course).toEqual(expect.any(String))
    expect(JSON.stringify(behind)).toContain('LineString')
    // Every step taken back: 2026-12-31 an empty drawing stayed as an unfinished one.
    await act(async () => { await latest.drawing!.onDraft(insertPoint(initial, 0, { id: 'x', at: [15, 50] })) })
    expect((await storedSession()).drawingDraft).toBeDefined()
    await act(async () => { await latest.drawing!.onDraft(initial) })
    expect((await storedSession()).drawingDraft).toBeUndefined()
    await use(DRAFT)
    expect(await asked()).toEqual(['1 další čára z původního souboru z mapy zmizí.', 'V exportu KML už nebudou styly a poznámky z původního souboru.'])
  })
})

describe('the question about a changed course', () => {
  /** A photo on the leg after TP 1, one near the end, and the course opened for editing. */
  async function openWithPhotos(more: object = {}) {
    const route = await putCompetition(RED)
    const points = (route!.exactPoints as unknown as { features: { geometry: { coordinates: LngLat } }[] }).features.map(({ geometry }) => geometry.coordinates)
    const between = (i: number): LngLat => [(points[i][0] + points[i + 1][0]) / 2, (points[i][1] + points[i + 1][1]) / 2]
    await putCompetition(RED, {
      markers: [
        photo('a', ...between(1), { label: 'A' }), photo('b', ...between(4), { label: 'B' }),
        photo('t', points[4][0], points[4][1], { name: 'tp4.jpg', flag: 'pick-turning' }),
      ],
      ...more,
    })
    await openApp()
    return points
  }

  it('says what happens to the photos, and leaves them where they are', async () => {
    await openWithPhotos()
    const before = await storedSession()
    await use(moved((await openDrawing()).initial, 1, 0.08))
    const lines = await asked()
    expect(lines).toContain('Po změně bude 1 fotka mimo koridor: A')
    expect(lines.join()).toMatch(/vzdálenost v odpovědním listu/)
    expect(screen.getByRole('dialog')).toHaveTextContent('Fotky zůstanou, kde jsou.')
    // Nothing is stored before the answer.
    expect((await storedSession()).geojson).toEqual(before.geojson)
    await confirm()
    expect((await storedSession()).markers).toEqual(before.markers)
  })

  // Found by a walk through the app on 2026-12-31: photos just put on the map have no letter
  // yet, and the summary did not say that they fell out of the corridor.
  it('names also the photos without a label, by their leg, and the signs', async () => {
    const points = await openWithPhotos()
    const [lng, lat] = [(points[1][0] + points[2][0]) / 2, (points[1][1] + points[2][1]) / 2]
    cleanup()
    await putCompetition(RED, {
      markers: [photo('a', lng, lat, { label: 'A', flag: undefined }), photo('new', lng, lat, { flag: undefined }), photo('chosen', lng, lat), photo('no', lng, lat, { flag: 'reject' })],
      groundMarkers: [{ id: 's', lng, lat, type: 'HOOK' }],
    })
    await openApp()
    await use(moved((await openDrawing()).initial, 1, 0.08))
    const lines = await asked()
    expect(lines).toContain('Po změně budou 3 fotky mimo koridor: A; bez štítku v úseku TP 1 → TP 2 (2)')
    expect(lines).toContain('Po změně bude 1 znak mimo koridor: Háček')
    expect(lines).toContain('1 fotce se změní vzdálenost v odpovědním listu: A')
  })

  // 2026-12-31: the summary named them, but afterwards nothing on the map said which they were.
  it('shows on the map what is outside the corridor afterwards, until it is dealt with', async () => {
    const points = await openWithPhotos()
    const [lng, lat] = [(points[1][0] + points[2][0]) / 2, (points[1][1] + points[2][1]) / 2]
    cleanup()
    // The sign has the id of a photo, and one photo was outside before already.
    await putCompetition(RED, {
      markers: [photo('a', lng, lat, { label: 'A' }), photo('new', lng, lat, { flag: undefined }), photo('far', lng + 1, lat)],
      groundMarkers: [{ id: 'a', lng, lat, type: 'HOOK' }],
    })
    await openApp()
    await use(moved((await openDrawing()).initial, 1, 0.08))
    await confirm()
    const notice = await screen.findByTestId('course-undo')
    expect(notice).toHaveTextContent('2 fotky jsou mimo koridor. 1 znak je mimo koridor.')
    expect([...latest.map!.highlighted!]).toEqual([])
    const before = await storedSession()
    await click('Zobrazit na mapě')
    expect([...latest.map!.highlighted!].sort()).toEqual(['photo:a', 'photo:new', 'sign:a'])

    // Looking stores nothing. A photo that was moved is settled.
    expect(await storedSession()).toEqual(before)
    await act(async () => { latest.map!.onMarkerDragEnd!('a', lng + 0.01, lat) })
    await waitFor(() => expect([...latest.map!.highlighted!].sort()).toEqual(['photo:new', 'sign:a']))
    expect(notice).toHaveTextContent('1 fotka je mimo koridor. 1 znak je mimo koridor.')
    await click('Zrušit zvýraznění')
    expect(latest.map!.highlighted!.size).toBe(0)
  })

  it('goes back to the drawing when the user does not agree', async () => {
    await openWithPhotos()
    const before = await storedText()
    const outcome = await use(moved((await openDrawing()).initial, 2, 0.08))
    expect(outcome()).toBe('pending')
    await click(/Zpět ke kreslení/)
    expect(outcome()).toBe('done')
    expect(screen.getByTestId('drawing')).toBeInTheDocument()
    expect(await storedText()).toBe(before)
  })

  it('takes the start of set 2 along with its point, and the names of photos when asked to', async () => {
    await openWithPhotos({ setBreakWaypointName: 'TP 4' })
    await putEditor(['SP - TP3', 'TP4 - FP'])
    const editor = await editorText()
    await use(withPointIn((await openDrawing()).initial, 1))
    const lines = await asked()
    expect(lines).toContain('TP 2 až TP 5 budou nově TP 3 až TP 6')
    expect(lines).toContain('Název tp4.jpg bude znamenat jiný bod')
    expect(lines).toContain('Nadpis listu v editoru zmiňuje TP4, po změně to bude TP 5.')
    // The older copy of the same sheets is not what is printed.
    expect(lines.join()).not.toContain('TP 1')
    expect(screen.getByRole('checkbox', { name: /tp4\.jpg → tp5/ })).toBeChecked()
    await confirm()
    const now = await storedSession()
    expect(now.setBreakWaypointName).toBe('TP 5')
    expect(now.markers.find(({ id }) => id === 't')!.displayName).toMatch(/^tp5/)
    expect(await editorText(), 'the editor owns its titles').toBe(editor)

    // Back again, but a photo the user has renamed meanwhile keeps his name.
    await act(async () => { latest.panel!.onPhotoRename!('t', 'kostel') })
    await click(/Vrátit předchozí trať/)
    await settle()
    const back = await storedSession()
    expect(back.setBreakWaypointName).toBe('TP 4')
    expect(back.markers.find(({ id }) => id === 't')!.displayName).toBe('kostel')
  })

  it('leaves the names alone when that is switched off, and gives them back otherwise', async () => {
    await openWithPhotos()
    await use(withPointIn((await openDrawing()).initial, 1))
    await asked()
    fireEvent.click(screen.getByRole('checkbox'))
    await confirm()
    expect((await storedSession()).markers.find(({ id }) => id === 't')!.displayName).toBeUndefined()
    await click(/Vrátit předchozí trať/)
    await settle()
    await use(withPointIn((await openDrawing()).initial, 1))
    await asked()
    await confirm()
    await click(/Vrátit předchozí trať/)
    await settle()
    const back = (await storedSession()).markers.find(({ id }) => id === 't')!
    expect(back.displayName ?? back.name).toBe('tp4.jpg')
  })

  it('asks for another start of set 2 when its point is gone', async () => {
    await openWithPhotos({ setBreakWaypointName: 'TP 2' })
    const { initial } = await openDrawing()
    await use(settled(keepStraight(removePoint(initial, initial.points[2].id), 1))!)
    expect(await asked()).toContain('Druhá sada začíná v TP 2, který po změně v trati nebude. Vyberte začátek znovu.')
    fireEvent.mouseDown(screen.getByRole('combobox'))
    const choices = within(screen.getByRole('listbox')).getAllByRole('option').map(({ textContent }) => textContent)
    expect(choices).toEqual(['Vybrat později', 'TP 1', 'TP 2', 'TP 3', 'TP 4'])
    fireEvent.click(screen.getByRole('option', { name: 'TP 3' }))
    await confirm()
    expect((await storedSession()).setBreakWaypointName).toBe('TP 3')
  })

  // Found by a review on 2026-12-31: the name said nothing before the change, and set 2 began there after it.
  it('drops a start of set 2 that names no point of the old course, before a new point gets that name', async () => {
    await openWithPhotos({ setBreakWaypointName: 'TP 6' })
    await use(withPointIn((await openDrawing()).initial, 1))
    expect((await asked()).join()).not.toContain('sada')
    await confirm()
    const now = await storedSession()
    expect(namesOf(now)).toContain('TP 6')
    expect(now.setBreakWaypointName).toBeNull()
    await click(/Vrátit předchozí trať/)
    await settle()
    expect((await storedSession()).setBreakWaypointName).toBe('TP 6')
  })

  // 2026-12-31: precision flying has one set, so the name stayed behind and meant another point
  // when the competition was a rally again.
  it.each([['its point has another number', 'TP 4', 'TP 5'], ['its point is gone', 'TP 2', null]])('under precision the start of set 2 goes along unasked: %s', async (_when, before, after) => {
    window.history.replaceState(null, '', '/?competitionId=comp-1&discipline=precision')
    await openWithPhotos({ setBreakWaypointName: before, discipline: 'precision' })
    const { initial } = await openDrawing()
    await use(after ? withPointIn(initial, 1) : settled(keepStraight(removePoint(initial, initial.points[2].id), 1))!)
    expect((await asked()).join()).not.toMatch(/sad[ay]/i)
    expect(screen.queryByRole('combobox')).toBeNull()
    await confirm()
    expect((await storedSession()).setBreakWaypointName ?? null).toBe(after)
  })

  // 2026-12-31: the change counted a start chosen during its own writing as its own.
  it('leaves a start of set 2 chosen right after the change alone when going back', async () => {
    await openWithPhotos({ setBreakWaypointName: 'TP 4' })
    await use(withPointIn((await openDrawing()).initial, 1))
    await asked()
    let release = () => {}
    const writing = new Promise<void>((done) => { release = done })
    whenFileIsOpened(async (name, isWriting) => {
      if (name === 'session.json' && isWriting) await writing
    })
    fireEvent.click(button('Použít změnu'))
    await screen.findByTestId('photo-map')
    await act(async () => { latest.panel!.onSetBreakChange!('TP 2'); release() })
    await screen.findByTestId('course-undo')
    await click(/Vrátit předchozí trať/)
    await settle(100)
    expect((await storedSession()).setBreakWaypointName).toBe('TP 2')
  })

  it('is asked again when the photos have changed meanwhile, and only then', async () => {
    await openWithPhotos()
    const [, , near] = await openWithPhotosAgain()
    await use(moved(latest.drawing!.initial, 2, 0.08))
    expect(await asked()).toContain('Po změně bude 1 fotka mimo koridor: A')
    // Another tab of the same page cannot do this, but an import still running can.
    await act(async () => { await addPhoto(near) })
    await confirm()
    expect(await asked()).toContain('Po změně budou 2 fotky mimo koridor: A, C')
    await confirm()
    expect(isAsking()).toBe(false)
    expect((await storedSession()).markers).toHaveLength(4)
  })
  /** The drawing opened over the photos, with a place near TP 2 on the old course. */
  const openWithPhotosAgain = async () => {
    const at = await pointAt(2), next = latest.drawing!.initial.points[3].at
    return [null, null, [(at[0] * 3 + next[0]) / 4, (at[1] * 3 + next[1]) / 4] as LngLat] as const
  }
  /** The photo map is not mounted while drawing; its callback is still that of the App. */
  const addPhoto = async ([lng, lat]: LngLat) => {
    latest.map!.onMarkerAdd!(lng, lat)
    await new Promise((done) => setTimeout(done, 20))
    const { markers } = await storedSession(), { id } = markers.at(-1)!
    latest.map!.onPhotoIncludeTrack!(id)
    latest.map!.onMarkerLabelChange!(id, 'C')
    await new Promise((done) => setTimeout(done, 20))
  }
})

describe('a file over drawn work', () => {
  // The user's case (2026-12-30): an old KML dropped by mistake on an unfinished course.
  it('asks before it replaces a draft, even without photos', async () => {
    await putCompetition(null, { drawingDraft: DRAFT })
    await openApp()
    expect(screen.getByTestId('course-draft')).toHaveTextContent('Máte rozkreslenou trať.')
    await choose(kmlFile('RED.kml'))
    expect(await asked()).toEqual(['Zahodí se trať, kterou máte rozkreslenou.'])
    expect(screen.getByRole('dialog')).toHaveTextContent('Nahradit rozkreslenou trať souborem?')
    await click(/Nechat, jak je/)
    await settle()
    expect((await storedSession()).drawingDraft).toEqual(DRAFT)
    expect((await storedSession()).geojson).toBeNull()

    await choose(kmlFile('RED.kml'))
    await asked()
    await confirm()
    expect((await storedSession()).drawingDraft).toBeUndefined()
    expect(namesOf(await storedSession())).toContain('TP 5')

    await click(/Vrátit rozkreslenou trať/)
    await settle()
    expect((await storedSession()).drawingDraft).toEqual(DRAFT)
    expect((await storedSession()).geojson).toBeNull()
  })

  it('asks before it replaces a drawn course, and is asked nothing for a plain file', async () => {
    await putCompetition(RED)
    await openApp()
    await choose(kmlFile('RED_SC.kml'))
    await screen.findByTestId('course-undo')
    expect(isAsking()).toBe(false)

    await use(moved((await openDrawing()).initial, 2, 0.01))
    await confirm()
    await choose(kmlFile('RED.kml'))
    expect(await asked()).toContain('Trať nakreslenou v aplikaci nahradí jiná.')
  })
  // Found by a review on 2026-12-31: rules or a chosen leg turned the course of a file into one drawn in the app.
  it.each(['a file', 'a file the app has written'] as const)('is asked nothing over %s for which only rules were set', async (what) => {
    await putCompetition(null, { drawingDraft: DRAFT })
    await openApp()
    await openDrawing()
    await use(DRAFT)
    // Such a file declares its legs, like a course that was drawn here.
    const { drawing: _, ...asFile } = await storedSession()
    cleanup()
    if (what === 'a file') await putCompetition(RED)
    else await putCompetition(null, asFile)
    await openApp()
    const { initial } = await openDrawing()
    await use({ ...initial, rules: { kind: 'fai', discipline: 'rally' } } as SettledDrawing)
    expect((await storedSession()).drawing!.rules).not.toBeNull()
    await choose(kmlFile('RED_SC.kml'))
    await screen.findByTestId('course-undo')
    expect(isAsking()).toBe(false)
    expect(namesOf(await storedSession())).toContain('SC 01')
    // The check was switched off without a word (2026-12-31).
    expect((await storedSession()).drawing!.rules).toEqual({ kind: 'fai', discipline: 'rally' })

    // Back again, it is still a course from a file.
    await click(/Vrátit předchozí trať/)
    await settle()
    await choose(kmlFile('RED_SC.kml'))
    await settle(100)
    expect(isAsking()).toBe(false)
    // Nor is the course of the new file one drawn in the app, although it keeps the rules.
    await choose(kmlFile('RED.kml'))
    await settle(100)
    expect(isAsking()).toBe(false)
    expect((await storedSession()).drawing!.rules).toEqual({ kind: 'fai', discipline: 'rally' })
  })
  it('asks also over a drawn course of straight legs that has come back', async () => {
    await putCompetition(null, { drawingDraft: DRAFT })
    await openApp()
    await openDrawing()
    await use(DRAFT)
    for (const next of [/Vrátit předchozí trať/, null]) {
      await choose(kmlFile('RED_SC.kml'))
      expect(await asked()).toContain('Trať nakreslenou v aplikaci nahradí jiná.')
      await confirm()
      if (next) await click(next)
      await settle()
    }
  })

  it('closes the drawing it has replaced, and only then', async () => {
    await putCompetition(null, { drawingDraft: DRAFT })
    await openApp()
    await openDrawing()
    // The tools of the map are away, so the file comes by a drop.
    const drop = () => act(async () => {
      fireEvent.drop(screen.getByTestId('drawing').parentElement!, { dataTransfer: { types: ['Files'], files: [kmlFile('RED.kml')], items: [] } })
    })
    await drop()
    await asked()
    await click(/Nechat, jak je/)
    expect(screen.getByTestId('drawing')).toBeInTheDocument()
    await drop()
    await asked()
    await confirm()
    expect(await screen.findByTestId('photo-map')).toBeInTheDocument()
    // A search that ends after that must not bring the draft back.
    await act(async () => { await latest.drawing!.onDraft(moved(DRAFT, 1, 0.01)) })
    expect((await storedSession()).drawingDraft).toBeUndefined()
  })

  it('a newer file takes the question of the older one away', async () => {
    await putCompetition(null, { drawingDraft: DRAFT })
    await openApp()
    await choose(kmlFile('RED.kml'))
    await asked()
    await choose(kmlFile('RED_SC.kml'))
    await settle(100)
    expect(screen.getAllByRole('dialog')).toHaveLength(1)
    await confirm()
    expect(namesOf(await storedSession())).toContain('SC 01')
    expect(isAsking()).toBe(false)
  })

  it('dropped over the question of a drawing does not leave that drawing waiting for ever', async () => {
    await putCompetition(RED)
    await openApp()
    const change = await use(moved((await openDrawing()).initial, 2, 0.01))
    await asked()
    await act(async () => {
      fireEvent.drop(screen.getByTestId('drawing').parentElement!, { dataTransfer: { types: ['Files'], files: [kmlFile('RED_SC.kml')], items: [] } })
    })
    await waitFor(() => expect(change()).toBe('done'))
  })

  it('does not lose a drawing begun after the change that is taken back', async () => {
    await putCompetition(RED)
    await openApp()
    await choose(kmlFile('RED_SC.kml'))
    await screen.findByTestId('course-undo')
    const { initial, onDraft, onClose } = await openDrawing()
    const begun = moved(initial, 1, 0.01)
    await act(async () => { await onDraft(begun); onClose() })
    await click(/Vrátit předchozí trať/)
    expect(await asked()).toEqual(['Zahodí se trať, kterou máte rozkreslenou.'])
    await click(/Nechat, jak je/)
    expect((await storedSession()).drawingDraft).toEqual(begun)
  })
})

describe('another tab takes the competition over while the question is open (2026-12-30)', () => {
  it.each(['file', 'drawing'] as const)('from a %s: it ends at once, with the draft and the picks stored', async (source) => {
    let handOver: (() => Promise<boolean>) | null = null
    vi.spyOn(competitionTab, 'onHandOver').mockImplementation((save) => { handOver = save; return () => {} })
    const course = await putCompetition(RED)
    const [lng, lat] = (course!.exactPoints as unknown as { features: { geometry: { coordinates: LngLat } }[] }).features[2].geometry.coordinates
    await putCompetition(RED, { markers: [photo('a', lng, lat, { label: 'A' })], drawingDraft: { ...DRAFT, course: 'other' } })
    await openApp()
    const { initial, onDraft } = await openDrawing()
    const draft = moved(initial, 1, 0.02)
    await act(async () => { await onDraft(draft) })
    if (source === 'drawing') await use(draft)
    else {
      await act(async () => { latest.drawing!.onClose() })
      await choose(kmlFile('RED_SC.kml'))
    }
    await asked()

    let agreed: boolean | null = null
    await act(async () => { void handOver!().then((saved) => { agreed = saved }) })
    await waitFor(() => expect(agreed).toBe(true))
    expect(isAsking()).toBe(false)
    const now = await storedSession()
    expect(now.drawingDraft).toEqual(draft)
    expect(now.geojson).toEqual(course!.geojson)
    expect(await storedPicks()).toEqual(['a'])
  })

  // 2026-12-31: whoever waits for the other work of the page must not wait for an answer nobody can give.
  it('also when the file comes only during the wait for photos', async () => {
    let handOver: (() => Promise<boolean>) | null = null
    vi.spyOn(competitionTab, 'onHandOver').mockImplementation((save) => { handOver = save; return () => {} })
    const course = await putCompetition(RED, { drawingDraft: DRAFT })
    await openApp()
    let release = () => {}
    importing.held = new Promise<void>((done) => { release = done })
    await choose(new File(['image'], 'late.jpg', { type: 'image/jpeg' }))
    let agreed: boolean | null = null
    await act(async () => { void handOver!().then((saved) => { agreed = saved }) })
    await choose(kmlFile('RED_SC.kml'))
    await asked()
    await act(async () => release())
    await waitFor(() => expect(agreed).toBe(true))
    await waitFor(() => expect(isAsking()).toBe(false))
    const now = await storedSession()
    expect(now.geojson).toEqual(course!.geojson)
    expect(now.markers.map(({ photoId }) => photoId)).toEqual(['pm-late.jpg'])
  })
})

describe('the first course, drawn', () => {
  it('is used without a question, and is not counted as an imported file', async () => {
    await putCompetition(null)
    await openApp()
    const empty = screen.getByTestId('empty-map')
    fireEvent.click(within(empty).getByRole('button', { name: 'Nakreslit trať' }))
    await screen.findByTestId('drawing')
    expect(latest.drawing!.initial.course).toBeNull()
    await act(async () => { await latest.drawing!.onDraft(DRAFT) })
    expect((await storedSession()).drawingDraft).toEqual(DRAFT)
    expect((await use(DRAFT))()).toBe('done')
    expect(isAsking()).toBe(false)
    const now = await storedSession()
    expect(now.drawingDraft).toBeUndefined()
    expect(namesOf(now)).toEqual(['SP', 'TP 1', 'FP'])
    expect(now.leftSegments).not.toBeNull()
    expect(screen.queryByTestId('course-undo')).toBeNull()
    expect(screen.queryByTestId('empty-map')).toBeNull()
    expect(track.mock.calls.map(([event]) => event)).not.toContain('route_imported')
    expect(button('Upravit trať')).toBeEnabled()
  })

  it('is refused when the computation would have to guess its legs, and nothing changes', async () => {
    await putCompetition(null, { drawingDraft: DRAFT })
    await openApp()
    await openDrawing()
    const before = await storedText()
    // The end of the first leg lies far from the point where the second one starts.
    const torn = { ...DRAFT, legs: [{ ...DRAFT.legs[0], line: [DRAFT.points[0].at, [15.1, 50.05]] }, DRAFT.legs[1]] } as SettledDrawing
    expect((await use(torn))()).toBe('failed')
    expect(screen.getByTestId('drawing')).toBeInTheDocument()
    expect(await storedText()).toBe(before)
  })

  it('leaves no draft behind when every step was taken back', async () => {
    await putCompetition(RED)
    await openApp()
    const { initial, onDraft } = await openDrawing()
    await act(async () => { await onDraft(moved(initial, 1, 0.01)) })
    expect((await storedSession()).drawingDraft).toBeDefined()
    await act(async () => { await onDraft(initial) })
    expect((await storedSession()).drawingDraft).toBeUndefined()
  })
})

describe('a step made while the drawing is being used', () => {
  // The drawing itself takes none (2026-12-31), but the way of a leg may still arrive.
  const NEWER = insertPoint(DRAFT, 3, { id: 'late', at: [15.6, 50.2] })
  const useAndGoOn = () => act(async () => {
    const using = latest.drawing!.onApply(DRAFT)
    await latest.drawing!.onDraft(NEWER)
    await using
  })

  it('stays as a draft of the first course', async () => {
    await putCompetition(null, { drawingDraft: DRAFT })
    await openApp()
    await openDrawing()
    await useAndGoOn()
    const now = await storedSession()
    expect(namesOf(now)).toEqual(['SP', 'TP 1', 'FP'])
    expect(now.drawingDraft).toEqual({ ...NEWER, course: now.drawing!.course })
    // It goes on from the course that has just been made, so nothing about it is old.
    expect(screen.getByTestId('course-draft')).toHaveTextContent('Máte rozkreslenou změnu trati.')
    expect((await openDrawing()).initial.points).toHaveLength(4)
  })

  it('stays also when only the rules are new', async () => {
    await putCompetition(null, { drawingDraft: DRAFT })
    await openApp()
    await openDrawing()
    await use(DRAFT)
    const { initial, onApply, onDraft } = await openDrawing()
    const newer = insertPoint(initial, 3, { id: 'late', at: [15.6, 50.2] })
    await act(async () => {
      const using = onApply({ ...initial, rules: { kind: 'fai', discipline: 'rally' } } as SettledDrawing)
      await onDraft(newer)
      await using
    })
    const now = await storedSession()
    expect(now.drawing!.rules).toEqual({ kind: 'fai', discipline: 'rally' })
    expect(now.drawingDraft).toEqual(newer)
  })
})

/** Found by a review on 2026-12-31: the drawing loaded the page anew at once and lost the photos on their way in. */
describe('loading the page anew after an update', () => {
  const reload = vi.fn()
  beforeEach(() => {
    reload.mockReset()
    // jsdom does not let `location.reload` be replaced.
    const { href, search, pathname, origin, hash } = window.location
    vi.stubGlobal('location', { href, search, pathname, origin, hash, reload })
  })
  /** Begin importing a photo and leave it in the middle. */
  const holdImport = async () => {
    let release = () => {}
    importing.held = new Promise<void>((done) => { release = done })
    await choose(new File(['image'], 'late.jpg', { type: 'image/jpeg' }))
    return release
  }

  it.each(['drawing', 'photo map'] as const)('from the %s waits for a running import', async (from) => {
    await putCompetition(RED)
    await openApp()
    const release = await holdImport()
    if (from === 'drawing') await openDrawing()
    await act(async () => { void (from === 'drawing' ? latest.drawing!.reload!() : latest.map!.onReload()) })
    await settle(100)
    expect(reload).not.toHaveBeenCalled()
    if (from === 'photo map') expect(screen.getByTestId('reloading')).toHaveTextContent('Ukládám práci a načítám stránku znovu…')
    await act(async () => release())
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect((await storedSession()).markers.map(({ photoId }) => photoId)).toEqual(['pm-late.jpg'])
  })

  const NOT_RELOADED = 'Stránka se znovu nenačetla: práci se nepodařilo uložit, nebo se načítání zastavilo.'
  // 2026-12-31: the message stayed for ever, the drawing was held and another press did nothing.
  it.each(['drawing', 'photo map'] as const)('from the %s ends the wait when the user stops it in the browser', async (from) => {
    const wait = globalThis.setTimeout
    // The limit for a page that is going away, made short.
    vi.stubGlobal('setTimeout', (run: () => void, ms?: number) => wait(run, ms === 15_000 ? 60 : ms))
    await putCompetition(RED)
    await openApp()
    if (from === 'drawing') await openDrawing()
    for (const times of [1, 2]) {
      let answer: unknown = 'none yet'
      await act(async () => {
        if (from === 'drawing') void (latest.drawing!.reload!() as Promise<unknown>).then((given) => { answer = given })
        else latest.map!.onReload()
      })
      await waitFor(() => expect(reload).toHaveBeenCalledTimes(times))
      if (from === 'drawing') await waitFor(() => expect(answer).toBe(false))
      else {
        await waitFor(() => expect(screen.queryByTestId('reloading')).toBeNull())
        expect(await screen.findByText(NOT_RELOADED)).toBeInTheDocument()
      }
    }
  })

  it.each(['drawing', 'photo map'] as const)('from the %s stays when the work cannot be saved, and ends the wait', async (from) => {
    await putCompetition(RED)
    await openApp()
    const { onDraft } = await openDrawing()
    whenFileIsOpened((name, isWriting) => {
      if (name === 'session.json' && isWriting) throw new DOMException('full', 'QuotaExceededError')
    })
    await act(async () => { await onDraft(DRAFT) })
    if (from === 'drawing') {
      let isSaved: unknown = null
      await act(async () => { isSaved = await latest.drawing!.reload!() })
      expect(isSaved).toBe(false)
    } else {
      await act(async () => { latest.drawing!.onClose() })
      await act(async () => { latest.map!.onReload() })
      expect(await screen.findByText(NOT_RELOADED)).toBeInTheDocument()
      expect(screen.queryByTestId('reloading')).toBeNull()
    }
    expect(reload).not.toHaveBeenCalled()
  })
})

/**
 * Found by a review on 2026-12-31: a route import begun while the page waited for photos was not
 * waited for. The page went away without the course, even with the question about it open.
 */
describe.each(['reload', 'editor'] as const)('files that come while the page is about to go away (%s)', (way) => {
  const reload = vi.fn()
  const EDITOR_PAGE = '/photo-helper/'
  beforeEach(() => {
    reload.mockReset()
    // jsdom does not let `location` be replaced in part.
    const { href, search, pathname, origin, hash } = window.location
    vi.stubGlobal('location', { href, search, pathname, origin, hash, reload })
  })
  const isGone = () => (way === 'reload' ? reload.mock.calls.length > 0 : window.location.href.includes(EDITOR_PAGE))
  const goAway = () => (way === 'reload' ? act(async () => { latest.map!.onReload() }) : click(/^Foto editor$/))
  /** Begin importing a photo and leave it in the middle. */
  const holdPhotos = async () => {
    let release = () => {}
    importing.held = new Promise<void>((done) => { release = done })
    await choose(new File(['image'], 'late.jpg', { type: 'image/jpeg' }))
    return () => act(async () => release())
  }
  /** Hold every reading, or every writing, of the original file of a course. */
  const holdOriginal = (what: 'read' | 'written') => {
    let release = () => {}
    const held = new Promise<void>((done) => { release = done })
    whenFileIsOpened((name, isWriting) => (name.startsWith('original-kml') && isWriting === (what === 'written') ? held : undefined))
    return () => act(async () => release())
  }

  it('a course begun during the wait for photos is stored first', async () => {
    await putCompetition(null)
    await openApp()
    const releasePhotos = await holdPhotos()
    await goAway()
    const releaseCourse = holdOriginal('written')
    await choose(kmlFile('RED_SC.kml'))
    await releasePhotos()
    await settle(100)
    expect(isGone()).toBe(false)
    await releaseCourse()
    await waitFor(() => expect(isGone()).toBe(true))
    const now = await storedSession()
    expect(namesOf(now)).toContain('SC 01')
    expect(now.markers.map(({ photoId }) => photoId)).toEqual(['pm-late.jpg'])
  })

  it.each([[/^Nahradit trať$/, true], [/^Nechat, jak je$/, false]] as const)('the question about it stays open and says what waits for it, answer %s', async (answer, isReplaced) => {
    await putCompetition(RED, { drawingDraft: DRAFT })
    await openApp()
    const releasePhotos = await holdPhotos()
    await goAway()
    await choose(kmlFile('RED_SC.kml'))
    await asked()
    await releasePhotos()
    await settle(100)
    expect([isGone(), isAsking()]).toEqual([false, true])
    expect(screen.getByRole('dialog')).toHaveTextContent(way === 'reload' ? 'Stránka se načte znovu, až odpovíte.' : 'Další stránka se otevře, až odpovíte.')
    // The way back is lost with the page.
    expect(screen.getByRole('dialog')).not.toHaveTextContent('Změnu půjde vrátit')
    await click(answer)
    await waitFor(() => expect(isGone()).toBe(true))
    expect(namesOf(await storedSession()).includes('SC 01')).toBe(isReplaced)
  })

  it('a course on its way in before that still gets its question', async () => {
    await putCompetition(RED, { drawingDraft: DRAFT })
    await openApp()
    const release = holdOriginal('read')
    await choose(kmlFile('RED_SC.kml'))
    await goAway()
    await release()
    await asked()
    expect(isGone()).toBe(false)
    await confirm()
    await waitFor(() => expect(isGone()).toBe(true))
    expect(namesOf(await storedSession())).toContain('SC 01')
  })

  it('one that comes when nothing can wait any more is refused aloud, until the page is back', async () => {
    await putCompetition(null)
    await openApp()
    await goAway()
    await waitFor(() => expect(isGone()).toBe(true))
    await choose(kmlFile('RED.kml'))
    expect(await screen.findByText(/^Soubory se nenačetly, protože se tato stránka právě zavírá/)).toBeInTheDocument()
    await settle(100)
    expect((await storedSession()).geojson).toBeNull()

    // The Back button may show this very page again.
    await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })) })
    await choose(kmlFile('RED.kml'))
    await settle(100)
    expect((await storedSession()).geojson).not.toBeNull()
  })
})

describe('a draft that waits', () => {
  it('says when the course has changed since, and is thrown away only after a question', async () => {
    await putCompetition(RED, { drawingDraft: DRAFT })
    await openApp()
    const notice = screen.getByTestId('course-draft')
    expect(notice).toHaveTextContent('trať se od té doby změnila')
    fireEvent.click(within(notice).getByRole('button', { name: 'Zahodit' }))
    await click('Nechat')
    expect((await storedSession()).drawingDraft).toEqual(DRAFT)
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    fireEvent.click(within(notice).getByRole('button', { name: 'Zahodit' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Zahodit' }))
    await waitFor(() => expect(screen.queryByTestId('course-draft')).toBeNull())
    await settle()
    expect((await storedSession()).drawingDraft).toBeUndefined()
  })
})
