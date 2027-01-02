import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DISCIPLINE_CONFIGS } from '@airq/shared-route-core'
import { appendPoint, distanceM, EMPTY_DRAWING, movePoint, type LngLat } from '@airq/shared-route-network'
import { I18nProvider } from '../../contexts/I18nContext'
import { createDrawingStore } from '../drawingStore'
import { boundsOf, legFeatures, middleOf, photoFeatures } from '../courseFeatures'
import { createLegSearcher } from '../legSearcher'
import { createLegWorker } from '../legWorker'
import { drawingLocales } from '../texts'
import { OPENING_TEXTS } from '../openingTexts'
import { DrawingMode } from '..'
import { fakeMap, resetFakeMap } from './support/fakeMap'
import { through } from './support/screen'
import { A, B, C, D, RIVER_BEND, smallNetwork } from './support/smallNetwork'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('the history', () => {
  const ADD = { what: 'add' } as const
  const add = (id: string, at: LngLat) => (drawing: typeof EMPTY_DRAWING) => appendPoint(drawing, { id, at })

  it('forgets what was taken back once something else is drawn', () => {
    const store = createDrawingStore(EMPTY_DRAWING)
    store.edit(add('a', A), ADD); store.edit(add('b', B), ADD); store.undo(); store.edit(add('c', C), ADD)
    expect(store.redo()).toBeNull()
    expect(store.get().present.points.map(({ id }) => id)).toEqual(['a', 'c'])
  })
  it('has no step for an edit that changes nothing', () => {
    const store = createDrawingStore(through([A, B, C]))
    expect(store.edit((drawing) => movePoint(drawing, 'p1', B), { what: 'move' })).toBe(false)
    expect(store.undo()).toBeNull()
  })
  it('keeps a hundred steps', () => {
    const store = createDrawingStore(EMPTY_DRAWING)
    for (let i = 0; i < 120; i += 1) store.edit((drawing) => ({ ...drawing, points: [{ id: String(i), at: A }] }), ADD)
    let steps = 0
    while (store.undo()) steps += 1
    expect(steps).toBe(100)
  })
  // 2026-12-31: steps made while the course was being used went away with the drawing.
  it('takes no step while it is held, only answers to searches', () => {
    const store = createDrawingStore(EMPTY_DRAWING)
    const point = (id: string) => (drawing: typeof EMPTY_DRAWING) => ({ ...drawing, points: [{ id, at: A }] })
    store.edit(point('a'), ADD)
    store.edit(point('b'), ADD)
    store.undo()
    const before = store.get()
    store.hold(true)
    expect([store.edit(point('c'), ADD), store.undo(), store.redo()]).toEqual([false, null, null])
    expect(store.get()).toBe(before)
    store.settle((drawing) => ({ ...drawing, dataVersion: 'x' }))
    expect(store.get().present.dataVersion).toBe('x')
    store.hold(false)
    expect(store.redo()?.name).toEqual(ADD)
  })

  it('gives the answer to a search to every drawing that waits for it', () => {
    const store = createDrawingStore(EMPTY_DRAWING)
    store.edit(add('a', A), ADD); store.edit(add('b', B), ADD); store.undo()
    store.settle((drawing) => ({ ...drawing, dataVersion: 'x' }))
    const { past, present, future } = store.get()
    expect([...past.map(({ drawing }) => drawing), present, ...future.map(({ drawing }) => drawing)].map(({ dataVersion }) => dataVersion)).toEqual(['x', 'x', 'x'])
  })

  // 2027-01-01: "Zpět" says what it would take back.
  it('names each step, forth as well as back', () => {
    const store = createDrawingStore(EMPTY_DRAWING), name = { what: 'move', params: { name: 'TP 3' } } as const
    store.edit(add('a', A), ADD); store.edit(add('b', B), name)
    expect(store.undo()?.name).toEqual(name)
    expect([store.get().past.at(-1)?.name, store.get().future[0].name]).toEqual([ADD, name])
    expect(store.redo()?.name).toEqual(name)
  })
  it('has a step also for a change of the variants alone, and gives them back with it', () => {
    const store = createDrawingStore(through([A, B, C])), variants = { before: { variants: [], open: null }, after: { variants: [], open: 'x' } }
    expect(store.edit((drawing) => drawing, { what: 'variantNew', params: { name: 'A' } }, { variants })).toBe(true)
    const shown = store.get().present
    expect(store.undo()?.variants).toBe(variants)
    expect(store.get().present).toBe(shown)
    expect(store.redo()?.variants).toBe(variants)
  })
})

describe('the worker', () => {
  const water = { along: 'water', state: 'searching', scenic: true } as const

  it('first finds what the drawing waits for, then the offers, and asks for each file once', async () => {
    const network = smallNetwork(), store = createDrawingStore(through([A, B, C], { 0: water }))
    const worker = createLegWorker(store, createLegSearcher(network.read))
    worker.want([{ from: B, to: C }])
    expect(network.read).not.toHaveBeenCalled()
    worker.start()
    await worker.whenFound([{ from: B, to: C }])
    expect(store.get().present.legs[0].line).toContainEqual(RIVER_BEND)
    expect(worker.offers({ from: B, to: C })?.options.map(({ along }) => along)).toEqual(['straight', 'road'])
    const asked = network.read.mock.calls.map(([path]) => path)
    expect(asked[1]).toBe('water/75_250.bin')
    expect(new Set(asked).size).toBe(asked.length)
    worker.stop()
  })
  it('does nothing more once it is stopped', async () => {
    const network = smallNetwork(), store = createDrawingStore(through([A, B, C], { 0: water }))
    const worker = createLegWorker(store, createLegSearcher(network.read))
    network.hold()
    worker.start()
    worker.stop()
    worker.want([{ from: C, to: D }])
    network.release()
    await new Promise((resolve) => { setTimeout(resolve, 50) })
    expect(network.read.mock.calls.length).toBeLessThanOrEqual(2)
    expect(worker.offers({ from: C, to: D })).toBeUndefined()
  })
  it('leaves a leg open when its data are damaged, and reports no fault of the app', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    const network = smallNetwork(), store = createDrawingStore(through([A, B, C], { 0: water }))
    network.files['water/75_250.bin'] = 'nonsense'
    const worker = createLegWorker(store, createLegSearcher(network.read))
    worker.start()
    await waitFor(() => expect(store.get().present.legs[0].state).toBe('noData'))
    expect(worker.failure()).toBe('damaged')
    expect(log).not.toHaveBeenCalled()
    worker.stop()
  })
})

describe('the lines on the map', () => {
  it('show a scenic leg, one with a corridor and one without a way differently', () => {
    const drawing = through([A, B, C, D], { 0: { along: 'water', scenic: true }, 2: { along: 'rail', state: 'lost' } })
    expect(legFeatures(drawing, 1).features.map(({ properties }) => [properties!.look, properties!.selected])).toEqual([['scenic', false], ['corridor', true], ['open', false]])
  })
  it('say nothing about a photo but its place and label', () => {
    expect(photoFeatures([{ id: 'secret-name.jpg', lng: 15, lat: 50 }]).features).toEqual([{ type: 'Feature', properties: { label: '' }, geometry: { type: 'Point', coordinates: [15, 50] } }])
  })
  it('have their middle halfway along them, and the course its bounds', () => {
    const line: [LngLat, LngLat, LngLat] = [A, RIVER_BEND, B], middle = middleOf(line)
    expect(distanceM([middle, B])).toBeCloseTo(distanceM(line) / 2, 0)
    expect(middleOf([A, A])).toEqual(A)
    expect(boundsOf([B, A, C])).toEqual([[A[0], A[1]], [C[0], C[1]]])
    expect(boundsOf([])).toBeNull()
  })
})

describe('the dictionaries', () => {
  const placeholders = (text: string) => [...text.matchAll(/\{\{(\w+)\}\}/g)].map(([, name]) => name).sort()

  it('say the same in both languages', () => {
    const { cz, en } = drawingLocales
    expect(Object.keys(en).sort()).toEqual(Object.keys(cz).sort())
    for (const key of Object.keys(cz) as (keyof typeof cz)[]) {
      expect([key, placeholders(en[key])]).toEqual([key, placeholders(cz[key])])
      expect(en[key].trim() && cz[key].trim(), key).toBeTruthy()
    }
    expect(Object.keys(OPENING_TEXTS.en)).toEqual(Object.keys(OPENING_TEXTS.cz))
  })
  it('have no text that nobody uses', () => {
    const code = Object.values(import.meta.glob('../**/*.{ts,tsx}', { query: '?raw', import: 'default', eager: true })).join('\n')
    // These are put together from two parts, such as `along.${what}`.
    const composed = /^(along|breach|count|step|bar\.(undo|redo)|line\.(at|onto|of)|sheet|tour|airspace\.(forbidden|controlled|temporary|airfield|sport)$|rules\.(off|rally|precision|laa|own|leg|legs|total|turn)$|find\.(airport|airfield|military|ultralight|strip)$)/
    // `list.nextPoint.touch` goes in place of `list.nextPoint` for a finger.
    const used = (key: string) => composed.test(key) || code.includes(`'${key.replace(/\.touch$/, '')}'`)
    expect(Object.keys(drawingLocales.cz).filter((key) => !used(key))).toEqual([])
  })
})

describe('the way in', () => {
  const open = (props = {}) => render(
    <I18nProvider><DrawingMode initial={EMPTY_DRAWING} photos={[]} discipline="rally" ulClass="B" corridorConfig={DISCIPLINE_CONFIGS.rally} onDraft={() => {}} onApply={() => {}} onClose={() => {}} readData={smallNetwork().read} {...props} /></I18nProvider>,
  )

  it('says that it is opening, then shows the drawing', async () => {
    open()
    expect(screen.getByRole('status')).toHaveTextContent('Otevírám kreslení trati…')
    expect(await screen.findByRole('toolbar', { name: 'Kreslení trati' })).toBeVisible()
    expect(fakeMap.style).toBeTruthy()
  })
  // 2027-01-01: the open credits lay over the name of the last point.
  it('marks the credits of the map, so that the names of the points keep away from them', async () => {
    open()
    await screen.findByRole('toolbar', { name: 'Kreslení trati' })
    await waitFor(() => expect(screen.getByTestId('credits')).toHaveAttribute('data-map-cover', 'credits'))
  })
  it('offers to load the page anew when the drawing breaks down, as when it cannot be loaded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const reload = vi.fn(), onClose = vi.fn()
    // A drawing nobody can show stands for a part of the app that is gone: both end in the same boundary.
    open({ initial: { points: null }, reload, onClose })
    expect(await screen.findByRole('alert')).toHaveTextContent('Kreslení se nepodařilo otevřít')
    screen.getByRole('button', { name: 'Zavřít' }).click()
    screen.getByRole('button', { name: 'Načíst znovu' }).click()
    expect([reload.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 1])
  })
  it('shows the wait for that, and says when the page stays because something was not saved', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let end: (isSaved: boolean) => void = () => {}
    open({ initial: { points: null }, reload: () => new Promise<boolean>((resolve) => { end = resolve }) })
    fireEvent.click(await screen.findByRole('button', { name: 'Načíst znovu' }))
    expect(screen.getByRole('button', { name: 'Ukládám…' })).toBeDisabled()
    await act(async () => end(false))
    expect(screen.getByRole('alert')).toHaveTextContent('Stránka se znovu nenačetla: práci se nepodařilo uložit, nebo se načítání zastavilo.')
    expect(screen.getByRole('button', { name: 'Načíst znovu' })).toBeEnabled()
  })
})
