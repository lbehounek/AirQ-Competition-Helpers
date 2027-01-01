// The corridors shown while drawing (2026-12-31). They must be the ones "Použít trať" stores,
// or a builder would lay out his photos by corridors the course does not get.

import { act, cleanup, screen, waitFor } from '@testing-library/react'
import type { FeatureCollection } from 'geojson'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { corridorConfig, DISCIPLINE_CONFIGS } from '@airq/shared-route-core'
import { insertPoint, setScenic, settled, type CourseDrawing, type LngLat, type SettledDrawing } from '@airq/shared-route-network'
import { courseOfDrawing } from '../../routeImport/courseOfDrawing'
import { createCorridorMaker, type MakerPort, type Wanted } from '../corridors/corridorMaker'
import { corridorPreview } from '../corridors/corridorPreview'
import { fakeMap, resetFakeMap } from './support/fakeMap'
import { openDrawing, press, through } from './support/screen'
import { A, B, C, D } from './support/smallNetwork'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

const RALLY = DISCIPLINE_CONFIGS.rally
const FAR: LngLat = [15.4, 50.3], FARTHER: LngLat = [15.1, 50.4]
const course = through([A, B, C, D, FAR, FARTHER])
const usable = (drawing: CourseDrawing): SettledDrawing => settled(drawing)!

describe('the corridors of a drawing', () => {
  const winding = through([A, FAR, FARTHER, D], { 1: { along: 'own', line: [FAR, [15.35, 50.36], [15.2, 50.35], FARTHER] } as never })
  const cases: Record<string, CourseDrawing> = {
    'straight legs': course,
    'a leg without a corridor': setScenic(course, 3, true),
    'a winding leg': winding,
    'a leg too short for its gate': insertPoint(course, 2, { id: 'near', at: [B[0] + 0.0005, B[1]] }),
  }
  /** What a replaced file brings along must change nothing: notes, areas and a gate of its own. */
  const replaced = {
    drawing: course,
    geojson: {
      type: 'FeatureCollection' as const,
      features: [
        { type: 'Feature' as const, properties: { name: 'Hangár' }, geometry: { type: 'Point' as const, coordinates: [15.2, 50.2] } },
        { type: 'Feature' as const, properties: {}, geometry: { type: 'LineString' as const, coordinates: [[B[0] - 0.004, B[1]], B as [number, number], [B[0] + 0.004, B[1]]] } },
        { type: 'Feature' as const, properties: { name: 'Pole' }, geometry: { type: 'Polygon' as const, coordinates: [[[15, 50], [15.1, 50], [15.1, 50.1], [15, 50]]] } },
      ],
    },
  }
  for (const [what, drawing] of Object.entries(cases)) {
    for (const [name, config] of Object.entries({ rally: RALLY, 'rally from 1 NM': corridorConfig('rally', true), precision: DISCIPLINE_CONFIGS.precision })) {
      it(`are exactly those the course gets: ${what}, ${name}`, () => {
        const shown = corridorPreview(drawing, config)!
        for (const before of [null, replaced]) {
          const { prepared } = courseOfDrawing(usable(drawing), before, config)
          if (!prepared.ok) throw prepared.error
          const { leftSegments, rightSegments, gates } = prepared.route
          expect(shown.gates.length).toBeGreaterThan(0)
          expect(shown).toEqual({ left: (leftSegments as FeatureCollection).features, right: (rightSegments as FeatureCollection).features, gates: (gates as FeatureCollection).features })
        }
      })
    }
  }

  it('leave out a leg that is still searched, with its gate, and change no other', () => {
    const open = through([A, B, C, D, FAR, FARTHER], { 2: { along: 'road', state: 'searching', scenic: true } })
    const whole = corridorPreview(course, RALLY)!, shown = corridorPreview(open, RALLY)!
    const isOther = (_: unknown, i: number) => i !== 2
    expect(whole.gates).toHaveLength(5)
    expect(shown.gates).toEqual(whole.gates.filter(isOther))
    expect(shown.left).toEqual(whole.left.filter(({ properties }) => !(properties!.segment as string).endsWith('TP 2→TP 3')))
    expect(shown.left).toHaveLength(whole.left.length - 1)
  })

  // 2027-01-01: the legs without a gate were known by the name of their first point only.
  it('leave out the gate of the searched leg also when two points have one name', () => {
    const named = (drawing: CourseDrawing) => ({ ...drawing, points: drawing.points.map((point, i) => ({ ...point, name: ['SP', 'TP 1', 'TP 1', 'TP 2', 'FP'][i] })) })
    const near: LngLat = [B[0] + 0.0005, B[1]], places = [A, B, near, D, FAR]
    // The leg from the first TP 1 is too short for a gate; the one from the second is searched.
    const settledOne = corridorPreview(named(through(places)), RALLY)!
    expect(settledOne.gates).toHaveLength(3)
    const open = corridorPreview(named(through(places, { 2: { along: 'road', state: 'searching', scenic: true } })), RALLY)!
    expect(open.gates).toEqual([settledOne.gates[0], settledOne.gates[2]])
  })

  it('need a course: two points have none', () => {
    expect(corridorPreview(through([A, B]), RALLY)).toBeNull()
  })
})

describe('computing them beside the page', () => {
  /** A worker that answers when the test says so. */
  function heldWorker() {
    const listeners: Record<string, (event: unknown) => void> = {}
    const port = { postMessage: vi.fn(), terminate: vi.fn(), addEventListener: (type: string, listener: (event: unknown) => void) => { listeners[type] = listener } }
    return { port: port as unknown as MakerPort & typeof port, answer: (data: unknown) => listeners.message({ data }), fail: () => listeners.error({ message: 'boom' }) }
  }
  const wanted = (drawing: CourseDrawing): Wanted => ({ drawing, config: RALLY })
  const [first, second, third] = [[A, B, C], [A, B, D], [A, C, D]].map((places) => wanted(through(places)))

  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks() })

  it('asks for one at a time and leaves out those that are old already', () => {
    const { port, answer } = heldWorker(), onMade = vi.fn()
    const maker = createCorridorMaker(() => port, onMade)
    for (const one of [first, second, third]) maker.make(one)
    expect(port.postMessage.mock.calls).toEqual([[first]])
    answer('made')
    expect(onMade).toHaveBeenCalledExactlyOnceWith('made')
    expect(port.postMessage.mock.calls).toEqual([[first], [third]])
    maker.close()
    expect(port.terminate).toHaveBeenCalledOnce()
  })

  it('goes on in the page when the worker breaks down, with the newest drawing', () => {
    vi.useFakeTimers()
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { port, fail } = heldWorker(), onMade = vi.fn()
    const maker = createCorridorMaker(() => port, onMade)
    maker.make(first)
    maker.make(third)
    fail()
    vi.runAllTimers()
    expect(onMade).toHaveBeenCalledExactlyOnceWith(corridorPreview(third.drawing, RALLY))
    maker.make(second)
    vi.runAllTimers()
    expect(onMade).toHaveBeenLastCalledWith(corridorPreview(second.drawing, RALLY))
    expect(port.postMessage).toHaveBeenCalledOnce()
  })
})

describe('the corridors on the map of the drawing', () => {
  beforeEach(() => { localStorage.clear(); resetFakeMap(); vi.spyOn(console, 'error').mockImplementation(() => {}) })
  afterEach(() => { cleanup(); vi.restoreAllMocks() })
  const kinds = () => (fakeMap.sources['course-corridor'] as FeatureCollection).features.map(({ properties }) => properties!.kind as string)
  const toggle = () => screen.getByRole('switch', { name: 'Koridory v mapě' })

  it('are there at first, can be switched off, and the browser remembers that', async () => {
    const { unmount } = openDrawing({ initial: course })
    await waitFor(() => expect(kinds()).toContain('area'))
    expect(kinds()).toEqual(expect.arrayContaining(['border', 'gate']))
    act(() => toggle().click())
    expect(kinds()).toEqual([])
    unmount()
    openDrawing({ initial: course })
    expect(toggle()).not.toBeChecked()
    act(() => toggle().click())
    await waitFor(() => expect(kinds()).toContain('area'))
  })

  it('follow the course', async () => {
    openDrawing({ initial: course })
    await waitFor(() => expect(kinds().filter((kind) => kind === 'gate')).toHaveLength(5))
    // The last leg goes away with its point.
    act(() => screen.getAllByRole('button', { name: 'FP' })[0].click())
    press('Smazat')
    await waitFor(() => expect(kinds().filter((kind) => kind === 'gate')).toHaveLength(4))
  })
})
