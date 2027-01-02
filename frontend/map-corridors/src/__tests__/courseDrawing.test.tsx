/**
 * The way through drawing a course as people go it (docs, 2026-12-30): an empty competition,
 * points by clicks, the way of a leg, the next day, using the course, photos, a change, its
 * summary, and back. The real App, drawing, search, computation and storage; replaced are the
 * map canvas and the photo map with its panels, and the map data are three lines.
 */
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { MapProviderView } from '../map/MapProviderView'
import { clickMap, fakeMap, resetFakeMap } from '../drawing/__tests__/support/fakeMap'
import { A, B, C, D, smallNetwork } from '../drawing/__tests__/support/smallNetwork'

const latest: { map?: Parameters<typeof MapProviderView>[0] } = {}
vi.mock('../mapEngine', async () => (await import('../drawing/__tests__/support/fakeMap')).fakeMapEngine)
vi.mock('../map/MapProviderView', () => ({ MapProviderView: (props: Parameters<typeof MapProviderView>[0]) => { latest.map = props; return <div data-testid="photo-map" /> } }))
vi.mock('../components/PhotoListPanel', () => ({ PhotoListPanel: () => null }))
vi.mock('../components/NoGpsTray', () => ({ NoGpsTray: () => null }))
vi.mock('../onboarding/mapCorridorsTour', () => ({ startMapCorridorsTour: () => {}, markTourSeen: () => {}, scheduleAutoStartTour: () => () => {} }))
const data = vi.hoisted(() => ({ read: null as ((path: string) => Promise<ArrayBuffer>) | null }))
vi.mock('../drawing/courseData', () => ({ readCourseData: (path: string) => data.read!(path) }))

import {
  asked, button, choose, click, isAsking, openApp, putCompetition, settle, setUpDisk, storedSession, tearDownDisk,
} from './support/courseApp'
import { createKmlExport } from '../kmlExport/createKmlExport'

// A busy computer needs longer for a search than 15 s (2027-01-01); waiting ends with what is waited for.
configure({ asyncUtilTimeout: 60_000 })
vi.setConfig({ testTimeout: 400_000 })

beforeEach(() => { setUpDisk(); resetFakeMap(); data.read = smallNetwork().read })
afterEach(() => { cleanup(); tearDownDisk() })

/** The head of a leg in the list of the course. */
const leg = (name: string) => within(screen.getByRole('list')).getAllByRole('button').find((one) => one.hasAttribute('aria-expanded') && one.textContent!.startsWith(name))!
const namesOf = ({ geojson }: { geojson?: unknown }) => (geojson as { features: { geometry: { type: string }; properties: { name?: string } }[] })
  .features.filter(({ geometry }) => geometry.type === 'Point').map(({ properties }) => properties.name)

describe('a course from the first click to its change', () => {
  it('is drawn, put aside, used, changed after a summary, taken back, exported and loaded again', async () => {
    await putCompetition(null)
    await openApp()
    fireEvent.click(within(screen.getByTestId('empty-map')).getByRole('button', { name: 'Nakreslit trať' }))
    await screen.findByRole('button', { name: 'Použít trať' })
    expect(screen.queryByTestId('photo-map'), 'one map at a time').toBeNull()

    // Four clicks; the river is offered for the first leg.
    for (const place of [A, B, C, D]) clickMap(place)
    fireEvent.click(leg('SP → TP 1'))
    fireEvent.click(await screen.findByRole('button', { name: /^Řeka/ }))
    await settle()
    expect((await storedSession()).drawingDraft!.legs[0]).toMatchObject({ along: 'water', state: 'done', scenic: true })

    // The next day.
    cleanup()
    await openApp()
    fireEvent.click(within(screen.getByTestId('course-draft')).getByRole('button', { name: 'Pokračovat v kreslení' }))
    await screen.findByRole('button', { name: 'Použít trať' })
    expect(leg('TP 1 → TP 2')).toBeInTheDocument()
    await click('Použít trať')
    await screen.findByTestId('photo-map')
    expect(isAsking()).toBe(false)
    const first = await storedSession()
    expect(namesOf(first)).toEqual(['SP', 'TP 1', 'TP 2', 'FP'])
    expect(first.drawingDraft).toBeUndefined()

    // A photo beside the second leg, with a letter.
    await act(async () => { latest.map!.onMarkerAdd!((B[0] + C[0]) / 2, (B[1] + C[1]) / 2) })
    const { id } = latest.map!.markers![0]
    await act(async () => { latest.map!.onPhotoIncludeTrack!(id); latest.map!.onMarkerLabelChange!(id, 'A') })
    await settle()

    const placed = (await storedSession()).markers

    // A week later: a stray click adds nothing, the photo is a dot, the point goes away from it.
    await click('Upravit trať')
    await screen.findByRole('button', { name: 'Použít změnu' })
    clickMap([15.5, 50.5])
    expect(screen.queryByText(/TP 3/)).toBeNull()
    expect((fakeMap.sources['course-photos'] as { features: unknown[] }).features).toHaveLength(1)
    fakeMap.centre = [15.3, 50.2]
    fireEvent.click(leg('TP 2'))
    await click('Přesunout bod na střed')
    fireEvent.click(leg('TP 1 → TP 2'))
    fireEvent.click(await screen.findByRole('button', { name: /^Rovně/ }))
    fireEvent.click(leg('TP 2 → FP'))
    fireEvent.click(await screen.findByRole('button', { name: /^Rovně/ }))
    await click('Použít změnu')
    const lines = await asked()
    expect(lines).toContain('Po změně bude 1 fotka mimo koridor: A')
    expect(lines.join()).not.toContain('souboru')
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Použít změnu' }))
    await screen.findByTestId('course-undo')
    const second = await storedSession()
    expect(second.markers, 'photos stay where they are').toEqual(placed)
    expect(second.geojson).not.toEqual(first.geojson)

    await click('Vrátit předchozí trať')
    await settle()
    const back = await storedSession()
    expect(back.geojson).toEqual(first.geojson)
    expect(back.markers).toHaveLength(1)

    // The file of it gives the same course, and does not replace the drawing unasked.
    const { kml } = await createKmlExport({
      originalKml: null, route: back.geojson, corridorLines: [back.leftSegments, back.rightSegments, back.gates],
      markers: back.markers, groundMarkers: [], docName: 'Jarní rally',
    })
    await choose(new File([kml], 'jarni.kml'))
    // The change that was taken back is an unfinished drawing again, so that nothing is lost.
    expect(await asked()).toEqual(['Trať nakreslenou v aplikaci nahradí jiná.', 'Zahodí se trať, kterou máte rozkreslenou.'])
    fireEvent.click(button('Nahradit trať'))
    await waitFor(async () => expect((await storedSession()).drawing).toBeUndefined())
    const loaded = await storedSession()
    expect(loaded.leftSegments).toEqual(back.leftSegments)
    expect(namesOf(loaded)).toEqual(namesOf(back))
    expect(loaded.markers).toEqual(placed)
  })

  // Found by a review on 2026-12-31: the point was in neither the course nor a draft.
  it('takes no point clicked while the course is being used, so none is lost', async () => {
    await putCompetition(null)
    await openApp()
    fireEvent.click(within(screen.getByTestId('empty-map')).getByRole('button', { name: 'Nakreslit trať' }))
    await screen.findByRole('button', { name: 'Použít trať' })
    for (const place of [A, B, C]) clickMap(place)
    await settle()
    act(() => { fireEvent.click(screen.getByRole('button', { name: 'Použít trať' })) })
    clickMap(D)
    expect(within(screen.getByRole('list')).queryByText('TP 2')).toBeNull()
    await screen.findByTestId('photo-map')
    const now = await storedSession()
    expect(namesOf(now)).toEqual(['SP', 'TP 1', 'FP'])
    expect(now.drawingDraft).toBeUndefined()
  })

  it('goes on after an update of the app has taken the map data away: the course can be drawn straight and used', async () => {
    const gone = smallNetwork()
    gone.breakFiles('', 'missing')
    data.read = gone.read
    await putCompetition(null)
    await openApp()
    fireEvent.click(within(screen.getByTestId('empty-map')).getByRole('button', { name: 'Nakreslit trať' }))
    await screen.findByRole('button', { name: 'Použít trať' })
    clickMap(A)
    clickMap(B)
    // Both the ways of the legs and the airspace are gone; each says so.
    expect((await screen.findAllByRole('button', { name: 'Uložit a načíst znovu' })).length).toBeGreaterThan(0)
    expect(leg('SP → FP')).toHaveTextContent('Rovně')
    clickMap(C)
    await click('Použít trať')
    await screen.findByTestId('photo-map')
    expect(namesOf(await storedSession())).toEqual(['SP', 'TP 1', 'FP'])
  })
})
