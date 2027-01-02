/**
 * 2027-01-01: one press puts two points on a road and takes the corridor of the leg away. In a
 * competition that has photos already, the question before the change is used has to say what
 * it does to them. The real App is here, with the maps and the photo panel replaced.
 */
import { act, cleanup, configure, fireEvent, screen } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { answerSearch, insertPoint, keepAllStraight, openSearches, settled, type CourseDrawing, type LngLat } from '@airq/shared-route-network'
import type { DrawingModeProps } from '..'
import { moveOnto, stepsFor } from '../ontoLine'

const latest: { drawing?: DrawingModeProps } = {}
vi.mock('..', () => ({ DrawingMode: (props: DrawingModeProps) => { latest.drawing = props; return <div data-testid="drawing" /> } }))
vi.mock('../../map/MapProviderView', () => ({ MapProviderView: () => null }))
vi.mock('../../components/PhotoListPanel', () => ({ PhotoListPanel: () => null }))
vi.mock('../../components/NoGpsTray', () => ({ NoGpsTray: () => null }))
vi.mock('../../onboarding/mapCorridorsTour', () => ({ startMapCorridorsTour: () => {}, markTourSeen: () => {}, scheduleAutoStartTour: () => () => {} }))

import { asked, click, openApp, photo, putCompetition, settle, setUpDisk, storedSession, tearDownDisk } from '../../__tests__/support/courseApp'

configure({ asyncUtilTimeout: 8000 })
vi.setConfig({ testTimeout: 40_000 })
beforeEach(() => setUpDisk())
afterEach(() => { cleanup(); tearDownDisk() })

const [A, B, C]: LngLat[] = [[15, 50], [15.2, 50.1], [15.4, 50.1]]
const north = ([lng, lat]: LngLat, metres: number): LngLat => [lng, lat + metres / 111_195]

it('the question before the change says what points moved onto a road do to corridors and photos', async () => {
  const straight = keepAllStraight([A, B, C].reduce<CourseDrawing>(
    (drawing, at, i) => insertPoint(drawing, i, { id: `d${i}`, at }),
    { version: 1, course: null, points: [], legs: [], rules: null, dataVersion: null },
  ))
  await putCompetition(null)
  await openApp()
  const openDrawing = async () => {
    await act(async () => { fireEvent.click(document.querySelector('[data-tour="draw"]')!) })
    await screen.findByTestId('drawing')
  }
  const use = async (drawing: CourseDrawing) => {
    await act(async () => { void Promise.resolve(latest.drawing!.onApply(settled(drawing)!)).catch(() => {}) })
    await settle()
  }
  await openDrawing()
  await use(straight)
  cleanup()
  // A photo on the first leg, where its corridor is, as if imported meanwhile.
  const { geojson, leftSegments, rightSegments, gates, points, exactPoints, drawing } = await storedSession() as unknown as Record<string, unknown>
  await putCompetition(null, { geojson, leftSegments, rightSegments, gates, points, exactPoints, drawing, markers: [photo('a', 15.15, 50.075, { label: 'A' })] } as never)
  await openApp()
  await openDrawing()

  const near = { from: [{ along: 'road', distanceM: 300, isOn: false, at: north(A, 300), parts: [0] }], to: [{ along: 'road', distanceM: 800, isOn: false, at: north(B, 800), parts: [0] }] } as const
  const waiting = moveOnto(latest.drawing!.initial, stepsFor(latest.drawing!.initial, 0, near, 'road')[0])
  const [search] = openSearches(waiting), line = [near.from[0].at, [15.1, 50.2], near.to[0].at] as const
  await use(answerSearch(waiting, search, { way: { along: 'road', points: line, lengthM: 30_000 } as never, dataVersion: '2026-12-01' }))
  const lines = await asked()
  expect(lines).toContain('Po změně bude 1 fotka mimo koridor: A')
  await click('Použít změnu')
  await settle()
  expect((await storedSession() as unknown as { drawing: CourseDrawing }).drawing.points.map(({ at }) => at)).toEqual([near.from[0].at, near.to[0].at, C])
})
