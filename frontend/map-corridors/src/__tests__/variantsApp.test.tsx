// "Uložit" in the whole App, as the review of 2027-01-02 found it broken: a course made of A was
// written over B, and a map opened without a competition had no way to save at all.
import { act, cleanup, configure, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { clickMap, resetFakeMap } from '../drawing/__tests__/support/fakeMap'
import { A, B, C, D, smallNetwork } from '../drawing/__tests__/support/smallNetwork'

vi.mock('../mapEngine', async () => (await import('../drawing/__tests__/support/fakeMap')).fakeMapEngine)
vi.mock('../map/MapProviderView', () => ({ MapProviderView: () => <div data-testid="photo-map" /> }))
vi.mock('../components/PhotoListPanel', () => ({ PhotoListPanel: () => null }))
vi.mock('../components/NoGpsTray', () => ({ NoGpsTray: () => null }))
vi.mock('../onboarding/mapCorridorsTour', () => ({ startMapCorridorsTour: () => {}, markTourSeen: () => {}, scheduleAutoStartTour: () => () => {} }))
const outside = vi.hoisted(() => ({ read: null as ((path: string) => Promise<ArrayBuffer>) | null, openTool: vi.fn<(...to: unknown[]) => Promise<void>>() }))
vi.mock('../drawing/courseData', () => ({ readCourseData: (path: string) => outside.read!(path) }))
// Going to another page cannot be done here; where to is what matters.
vi.mock('@airq/shared-platform', async (original) => ({ ...(await original<typeof import('@airq/shared-platform')>()), openTool: (...to: unknown[]) => outside.openTool(...to) }))

import { button, click, openApp, putCompetition, settle, setUpDisk, storedJson, storedSession, storedVariantsFile, tearDownDisk, whenFileIsOpened } from './support/courseApp'

configure({ asyncUtilTimeout: 60_000 })
vi.setConfig({ testTimeout: 400_000 })

beforeEach(() => { setUpDisk(); resetFakeMap(); outside.read = smallNetwork().read; outside.openTool = vi.fn(async () => {}) })
afterEach(() => { cleanup(); tearDownDisk() })

const save = async (asNew = false) => { await act(async () => { fireEvent.keyDown(window, { key: asNew ? 'S' : 's', ctrlKey: true, shiftKey: asNew }) }); await settle() }
const field = () => screen.findByRole('textbox', { name: 'Název nové varianty' })
const saveNew = async (name: string) => {
  await save(true)
  const input = await field()
  fireEvent.change(input, { target: { value: name } })
  await act(async () => { fireEvent.submit(input.closest('form')!) })
  await waitFor(async () => expect((await storedVariantsFile())?.variants.map((one) => one.name)).toContain(name))
}
const startDrawing = async () => {
  fireEvent.click(within(screen.getByTestId('empty-map')).getByRole('button', { name: 'Nakreslit trať' }))
  await screen.findByRole('button', { name: 'Použít trať' })
}
const openVariant = async (name: string) => { await click(/Ukázat všechny varianty$/); await click(`Otevřít „${name}“`) }
/** The places of the points of each stored variant. */
const stored = async () => Object.fromEntries((await storedVariantsFile())!.variants.map(({ name, drawing }) => [name, drawing.points.map(({ at }) => at)]))
const E: [number, number] = [15.2, 50.2], F: [number, number] = [15.25, 50.1]

describe('"Uložit"', () => {
  it('writes the course in use into the variant it was made of, not into the one looked at meanwhile', async () => {
    await putCompetition(null)
    await openApp()
    await startDrawing()
    for (const place of [A, B, C]) clickMap(place)
    await saveNew('A')
    clickMap(D)
    await saveNew('B')
    await openVariant('A')
    await click('Přidávat body')
    clickMap(E)
    await click('Použít trať')
    await screen.findByTestId('photo-map')

    await click('Upravit trať')
    await screen.findByRole('button', { name: 'Použít změnu' })
    await openVariant('B')
    await click('Otevřít bez uložení')
    await waitFor(() => expect(button(/^B: varianta na obrazovce/)).toBeVisible())
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    await click('Zavřít')
    fireEvent.click(within(await screen.findByTestId('course-draft')).getByRole('button', { name: 'Zahodit' }))
    await settle()
    const again = screen.queryByRole('dialog')
    if (again) fireEvent.click(within(again).getByRole('button', { name: /Zahodit/ }))
    await settle()
    await click('Upravit trať')
    expect(await screen.findByRole('button', { name: /^A, upraveno/ })).toBeVisible()
    await save()
    await waitFor(async () => expect(await stored()).toEqual({ A: [A, B, C, E], B: [A, B, C, D] }))
  })

  it('asks for a name when the course was changed before the variants were there', async () => {
    await putCompetition(null)
    await openApp()
    await startDrawing()
    for (const place of [A, B, C]) clickMap(place)
    await saveNew('A')
    clickMap(D)
    await saveNew('B')
    await openVariant('A')
    await settle(300)
    cleanup()
    // What the preview and the released versions have stored: a drawing without its variant.
    const before = await stored()
    const draft = { ...(await storedSession()).drawingDraft!, variant: undefined }
    await putCompetition(null, { drawingDraft: draft })
    let go: () => void = () => {}
    const waiting = new Promise<void>((done) => { go = done })
    whenFileIsOpened((name, isWriting) => (name === 'variants.json' && !isWriting ? waiting : undefined))
    await openApp()
    fireEvent.click(within(screen.getByTestId('course-draft')).getByRole('button', { name: 'Pokračovat v kreslení' }))
    await screen.findByRole('button', { name: 'Použít trať' })
    await click('Přidávat body')
    clickMap(F)
    go()
    await waitFor(() => expect(button('Varianty trati')).toBeVisible())
    await save()
    expect(await field()).toBeVisible()
    expect(await stored()).toEqual(before)
  })
})

describe('a map opened without a competition', () => {
  beforeEach(() => window.history.replaceState(null, '', '/'))

  it('says where its course is, and makes a competition of it', async () => {
    vi.spyOn(navigator.storage, 'estimate').mockResolvedValue({ usage: 0, quota: 1e9 })
    await openApp()
    const notice = screen.getByTestId('no-competition')
    expect(notice).toHaveTextContent('nepatří k žádné soutěži. Trať je jen na této adrese v tomto prohlížeči')
    expect(within(notice).getByRole('button', { name: 'Založit soutěž' })).toBeDisabled()
    await startDrawing()
    for (const place of [A, B, C]) clickMap(place)
    await save()
    const menu = await screen.findByRole('dialog', { name: 'Možnosti uložení' })
    expect(menu).toHaveTextContent('nepatří k žádné soutěži')
    await act(async () => { fireEvent.click(within(menu).getByRole('button', { name: 'Založit soutěž' })) })
    await waitFor(() => expect(outside.openTool).toHaveBeenCalled())
    const [tool, { competitionId, discipline }] = outside.openTool.mock.lastCall as [string, { competitionId: string; discipline: string }]
    expect([tool, discipline]).toEqual(['map-corridors', 'rally'])
    const map = await storedJson(`competitions/${competitionId}/corridors/session.json`)
    expect(map.drawingDraft.points.map(({ at }: { at: unknown }) => at)).toEqual([A, B, C])
    expect((await storedJson('competitions-index.json')).competitions).toMatchObject([{ id: competitionId, name: 'Nová soutěž' }])
  })

  it('stays, with its course, when there is no room for a competition', async () => {
    await openApp()
    await startDrawing()
    for (const place of [A, B]) clickMap(place)
    await settle(300)
    vi.spyOn(navigator.storage, 'estimate').mockResolvedValue({ usage: 999_990_000, quota: 1e9 })
    fireEvent.click(within(screen.getByTestId('no-competition')).getByRole('button', { name: 'Založit soutěž' }))
    expect(await screen.findByText(/na disku není dost místa\. Trať zůstala tady/)).toBeVisible()
    expect(outside.openTool).not.toHaveBeenCalled()
    expect(button('Použít trať')).toBeEnabled()
  })
})
