// Nobody loses a variant without having been told which one "Uložit" writes into (2027-01-02).
//
// A course in use that was made of A, opened again after a look at B, was called "B, upraveno",
// and Ctrl+S wrote it over B. Here two variants go through every order of opening, editing,
// using, throwing away and loading the page anew, with the real hooks of the session, of the
// variants and of the drawing over a disk in memory. Only the map and the buttons are left out:
// what the screen does with them is three calls, repeated in `Screen` below.
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { useEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { corridorConfig } from '@airq/shared-route-core'
import { appendPoint, EMPTY_DRAWING, movePoint, newPointId, settled, type CourseDrawing, type LngLat } from '@airq/shared-route-network'
import type { DrawingModeProps } from '../drawing'
import { useDrawing } from '../drawing/useDrawing'
import { useVariantActions, type MakeStep } from '../drawing/variants/useVariantActions'
import { A, B, C, D } from '../drawing/__tests__/support/smallNetwork'
import { I18nProvider } from '../contexts/I18nContext'
import { useCorridorSessionOPFS, type CorridorSessionStore } from '../hooks/useCorridorSessionOPFS'
import { useCourseVariants, type CourseVariantsStore } from '../hooks/useCourseVariants'
import { useCourseChange } from '../routeImport/useCourseChange'
import { useCourseDrawing } from '../routeImport/useCourseDrawing'
import { keepingVariant, ofVariant } from '../variants/onScreen'
import { setUpDisk, storedVariantsFile, tearDownDisk } from './support/courseApp'

const CONFIG = corridorConfig('rally', false)
const NO_DATA = () => Promise.reject(new Error('only straight legs here'))

/** What the test can press: the buttons of the photo map, and those of the drawing while it is open. */
interface Photo { readonly session: CorridorSessionStore; readonly variants: CourseVariantsStore; readonly open: () => void; readonly drawing: object | null }
interface Drawn { readonly actions: ReturnType<typeof useVariantActions>; readonly edit: (change: (now: CourseDrawing) => CourseDrawing) => void; readonly use: () => Promise<void>; readonly close: () => void; readonly points: number }
const page: { photo: Photo | null; drawn: Drawn | null } = { photo: null, drawn: null }

function Screen({ initial, history, onDraft, onApply, onClose, variants }: Pick<DrawingModeProps, 'initial' | 'history' | 'onDraft' | 'onApply' | 'onClose'> & { variants: CourseVariantsStore }) {
  const { store, drawing } = useDrawing(initial, NO_DATA, onDraft, history)
  const makeStep: MakeStep = (change, name, beside) => store.edit(keepingVariant(variants.getVariants(), change), name, beside)
  const actions = useVariantActions({ store: variants, history: store, drawing, makeStep, say: () => {} })
  useEffect(() => { page.drawn = {
    actions, points: drawing.points.length, close: onClose,
    edit: (change) => { makeStep(change, { what: 'move' }, {}) },
    use: async () => { const ready = settled(drawing); if (ready) await onApply(actions.on ? ofVariant(ready, actions.on.variant.id) : ready) },
  } })
  useEffect(() => () => { page.drawn = null }, [])
  return null
}

function Competition() {
  const session = useCorridorSessionOPFS('comp-1'), { storage, competitionDir, closeIfDeleted } = session
  const variants = useCourseVariants({ storage, competitionDir, closeIfDeleted })
  const change = useCourseChange({ ...session, discipline: 'rally', config: CONFIG })
  const { drawing, openDrawing } = useCourseDrawing({ ...session, config: CONFIG, competitionId: 'comp-1', changeCourse: change.changeCourse })
  useEffect(() => { page.photo = { session, variants, open: openDrawing, drawing } })
  return drawing && <Screen {...drawing} variants={variants} />
}

const settle = () => act(async () => { for (let i = 0; i < 12; i++) await Promise.resolve() })
/** Until everything is on the disk. */
const written = () => act(async () => { await page.photo!.session.flushSession(); await page.photo!.variants.flushVariants() })
async function load(): Promise<void> {
  render(<I18nProvider><Competition /></I18nProvider>)
  await waitFor(() => { if (page.photo?.variants.state.status !== 'ready') throw new Error('loading') })
}
const openScreen = async (): Promise<Drawn> => {
  if (!page.photo!.drawing) { act(() => page.photo!.open()); await settle() }
  return page.drawn!
}
const idOf = (name: string) => page.photo!.variants.getVariants()!.variants.find((one) => one.name === name)!.id

/** Every edit makes another course, so that no two are the same by accident. */
let edits = 0
const somewhere = (): LngLat => { edits += 1; return [15 + (edits % 97) / 300, 50 + edits / 5000] }

const drawnThrough = (places: readonly LngLat[], from = EMPTY_DRAWING) => places.reduce((now, at) => appendPoint(now, { id: newPointId(), at }), from)

const DO = {
  'open A': async () => { const { actions } = await openScreen(); act(() => { actions.open(idOf('A')) }) },
  'open B': async () => { const { actions } = await openScreen(); act(() => { actions.open(idOf('B')) }) },
  // After the first draft was thrown away there is nothing to move, so a new course is drawn.
  edit: async () => {
    const at = somewhere(), drawn = await openScreen()
    act(() => drawn.edit((now) => (now.points.length ? movePoint(now, now.points[1].id, at) : drawnThrough([A, at, C], now))))
  },
  save: async () => { await openScreen(); act(() => { page.drawn!.actions.saveInto() }) },
  use: async () => { const drawn = await openScreen(); await act(() => drawn.use()) },
  // "Zavřít" and "Zahodit" on the photo map.
  discard: async () => { if (page.drawn) act(() => page.drawn!.close()); await act(async () => { await page.photo!.session.saveDrawingDraft(null) }) },
  reload: async () => { await written(); cleanup(); page.drawn = null; await load() },
} satisfies Record<string, () => Promise<void>>
type Action = keyof typeof DO

const shown = () => page.drawn?.actions.on ?? null
const contents = async (): Promise<Record<string, string>> => {
  await written()
  const { variants } = (await storedVariantsFile())!
  return Object.fromEntries(variants.map(({ name, drawing }) => [name, JSON.stringify(drawing)]))
}

/** Two variants with points in common, as when B is made of A. The draft is B. */
async function begin(): Promise<void> {
  setUpDisk()
  edits = 0
  await load()
  const drawn = await openScreen()
  act(() => drawn.edit(() => drawnThrough([A, B, C])))
  act(() => { page.drawn!.actions.saveNew('A') })
  act(() => page.drawn!.edit((now) => appendPoint(now, { id: newPointId(), at: D })))
  act(() => { page.drawn!.actions.saveNew('B') })
  await settle()
}

/** Do it all, edit once more and save. Every save may change only the variant the screen names, and nothing else may change any. */
async function run(order: readonly Action[]): Promise<void> {
  for (const [i, action] of ([...order, 'save', 'edit', 'save'] as Action[]).entries()) {
    const before = await contents()
    if (action === 'save') await openScreen()
    const named = action === 'save' && shown()?.isEdited ? [shown()!.variant.name] : []
    await DO[action]()
    await settle()
    const after = await contents(), changed = Object.keys(before).filter((name) => before[name] !== after[name])
    expect(changed, `written by "${action}", step ${i + 1} of ${order.join(', ')}, save, edit, save`).toEqual(named)
  }
}

const orders = <T,>(items: readonly T[]): T[][] =>
  (items.length ? items.flatMap((item, i) => orders([...items.slice(0, i), ...items.slice(i + 1)]).map((rest) => [item, ...rest])) : [[]])

beforeEach(() => { vi.spyOn(console, 'error').mockImplementation(() => {}) })
afterEach(() => { cleanup(); tearDownDisk() })

describe('"Uložit" writes only into the variant named on the screen', () => {
  it('in the order that wrote the course in use, made of A, over B', async () => {
    await begin()
    await run(['open A', 'edit', 'use', 'open B', 'discard'])
    expect(shown()?.variant.name).toBe('A')
  })

  it('in every order of opening, editing, using, saving, throwing away and loading anew', async () => {
    // Beginning with a loaded page, with nothing to save or to throw away they only repeat shorter ones.
    const all = orders<Action>(['open A', 'edit', 'save', 'use', 'open B', 'discard', 'reload']).filter(([first]) => first === 'open A' || first === 'edit')
    expect(all).toHaveLength(1440)
    for (const order of all) {
      await begin()
      await run(order)
      cleanup()
      tearDownDisk()
    }
    setUpDisk() // for `afterEach`
  }, 400_000)

  it('asks for a name where nobody knows: a draft stored without the variant it belongs to', async () => {
    await begin()
    await DO['open A']()
    await DO.edit()
    const { getLiveSession, saveDrawingDraft } = page.photo!.session, draft = { ...getLiveSession()!.drawingDraft!, variant: undefined }
    act(() => page.drawn!.close())
    await act(async () => { await saveDrawingDraft(draft) })
    await DO.reload()
    await openScreen()
    expect(shown()).toBeNull()
  })
})
