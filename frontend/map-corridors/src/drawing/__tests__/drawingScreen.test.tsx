import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setProviderToken } from '../../config/mapProviders'
import { clickMap, drawn, fakeMap, resetFakeMap } from './support/fakeMap'
import { button, offered, openDrawing, press, row, rows, said, through } from './support/screen'
import { A, ABROAD, B, C, D, RIVER_BEND, smallNetwork } from './support/smallNetwork'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)
vi.mock('../remoteSearcher', async () => ({ searcherFor: (await import('./support/ruledSearcher')).ruledSearcher }))

const RIVER = /^Řeka/, ROAD = /^Silnice/, STRAIGHT = /^Rovně \d/
const WATER_LEG = { along: 'water', state: 'searching', scenic: true } as const
const APPLY = 'Použít trať', SUGGEST = 'Vést\u00a0podél mapy'

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('drawing a course', () => {
  it('goes from the first click to a course to use', async () => {
    const { latest, onApply, onDraft } = openDrawing()
    expect(onDraft).not.toHaveBeenCalled()
    expect(screen.getByText('Klikněte do mapy na SP, otočné body a FP')).toBeVisible()
    clickMap(A)
    clickMap(B)
    // Two points are no course yet; the button says so and leads to what is missing.
    expect(button(APPLY)).toHaveAttribute('aria-disabled', 'true')
    press(APPLY)
    expect(onApply).not.toHaveBeenCalled()
    expect(document.activeElement).toHaveTextContent('Přidejte další body, aspoň 1')
    clickMap(C)
    expect(rows().map((text) => text.split(/Rovně/)[0])).toEqual(['SP', 'SP → TP 1', 'TP 1', 'TP 1 → FP', 'FP'])
    fireEvent.click(row('SP → TP 1'))
    fireEvent.click(await offered(RIVER))
    expect(latest().legs.map(({ along, scenic, state }) => [along, scenic, state])).toEqual([['water', true, 'done'], ['straight', false, 'done']])
    expect(latest().legs[0].line).toContainEqual(RIVER_BEND)
    expect(screen.getByText(/^Úsek je teď bez koridoru/)).toBeVisible()
    press(APPLY)
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1))
    expect(onApply.mock.calls[0][0]).toMatchObject({ points: latest().points, legs: latest().legs })
  })

  it('offers only what leads there, each way with its length', async () => {
    // From a place 20 m away from the river, which is still on it.
    openDrawing({ initial: through([[A[0], A[1] - 0.00018], B, C]) })
    fireEvent.click(row('SP → TP 1'))
    await offered(RIVER)
    const ways = screen.getByRole('group', { name: 'Kudy povede úsek SP → TP 1' })
    // By the names a screen reader gets: until 2026-12-30 the tooltip left only the length there.
    expect(within(ways).getAllByRole('button').map((way) => way.getAttribute('aria-label') ?? way.textContent)).toEqual([
      expect.stringMatching(/^Rovně \d,\d\s?km$/), expect.stringMatching(/^Řeka \d+,\d\s?km$/),
    ])
    expect(button(STRAIGHT)).toHaveAttribute('aria-pressed', 'true')
    fireEvent.click(button(RIVER))
    fireEvent.click(row('TP 1 → FP'))
    await offered(ROAD)
    expect(screen.queryByRole('button', { name: RIVER })).toBeNull()
    expect(drawn('course-offers')).toHaveLength(2)
  })

  it('inserts a point where the leg was clicked, and both parts go on along the river', async () => {
    const { latest } = openDrawing({ initial: through([A, B, C]) })
    fireEvent.click(row('SP → TP 1'))
    fireEvent.click(await offered(RIVER))
    clickMap([15.0601, 50.0731], 0)
    press('Vložit bod')
    expect(latest().points).toHaveLength(4)
    expect(latest().points[1].at[0]).toBeCloseTo(RIVER_BEND[0], 2)
    await waitFor(() => expect(latest().legs.slice(0, 2).map(({ along, state }) => [along, state])).toEqual([['water', 'done'], ['water', 'done']]))
    expect(document.activeElement).toBe(row('TP 1'))
    expect(fakeMap.sources.course).toBeDefined()
    // 2027-01-01: the way a half has already, chosen once more, was a step of its own.
    const { legs } = latest()
    fireEvent.click(row('SP → TP 1'))
    fireEvent.click(await offered(RIVER))
    expect(latest().legs.map(({ line }) => line)).toEqual(legs.map(({ line }) => line))
    press('Zpět')
    expect(latest().points).toHaveLength(3)
  })

  it('moves a point by dragging, and shows its legs as straight lines on the way', async () => {
    const { latest, onDraft } = openDrawing({ initial: through([A, B, C]) })
    const badge = within(screen.getAllByTestId('marker').find((one) => one.textContent === 'TP 1')!).getByText('TP 1')
    // jsdom has no PointerEvent with these fields.
    const pointer = (type: string, target: EventTarget, x: number, y: number) =>
      act(() => { target.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }), { pointerId: 1, isPrimary: true })) })
    pointer('pointerdown', badge, 5e8, 5e8)
    pointer('pointermove', window, 5e8 + 20, 5e8 - 30)
    expect(drawn('course')[0].geometry.coordinates[1]).toEqual([expect.closeTo(B[0] + 0.02, 5), expect.closeTo(B[1] + 0.03, 5)])
    expect(onDraft).not.toHaveBeenCalled()
    pointer('pointerup', window, 5e8 + 20, 5e8 - 30)
    expect(latest().points[1].at).toEqual([expect.closeTo(B[0] + 0.02, 5), expect.closeTo(B[1] + 0.03, 5)])
    expect(said()).toBe('Bod TP 1 posunut')
  })

  it('deletes a point and joins its neighbours', () => {
    const { latest } = openDrawing({ initial: through([A, B, C, D]) })
    fireEvent.click(row('TP 1'))
    press('Smazat')
    expect(latest().points.map(({ at }) => at)).toEqual([A, C, D])
    expect(latest().legs[0].line).toEqual([A, C])
    expect(document.activeElement).toBe(row('SP'))
  })

  it('goes back and forth by the buttons and by the keys, but not while a field is edited', async () => {
    const { latest } = openDrawing()
    ;[A, B, C].forEach((place) => clickMap(place))
    const count = () => latest().points.length
    press('Zpět')
    expect(count()).toBe(2)
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(count()).toBe(1)
    fireEvent.keyDown(window, { key: 'Z', ctrlKey: true, shiftKey: true })
    press('Znovu')
    expect(count()).toBe(3)
    expect(button('Znovu')).toBeDisabled()
    press('Pravidla: vypnuto')
    press('Vlastní')
    fireEvent.keyDown(screen.getByRole('spinbutton', { name: 'Počet úseků, nejvýš' }), { key: 'z', ctrlKey: true })
    expect(count()).toBe(3)
  })

  // 2026-12-31: a press on "Navrhnout" changed the whole course before anybody saw what it would do.
  it('shows a suggestion before it is used, and takes it back in one step', async () => {
    const { latest, onDraft } = openDrawing({ initial: through([A, B, C]) })
    expect(button(SUGGEST)).toHaveAttribute('title', expect.stringMatching(/Změní se až po potvrzení/))
    press(SUGGEST)
    expect(screen.getByText(/^Hledám cesty podél mapy/)).toBeVisible()
    expect(await screen.findByText(/^Návrh změní 2 úseky, trať \+\d+,\d\skm, bez koridoru\.$/)).toBeVisible()
    // On the map, and nothing of it in the course.
    expect(drawn('course-suggested')).toHaveLength(2)
    expect(onDraft).not.toHaveBeenCalled()
    press('Použít návrh')
    expect(latest().legs.map(({ along }) => along)).toEqual(['water', 'road'])
    expect(drawn('course-suggested')).toEqual([])
    expect(button(SUGGEST)).toHaveFocus()
    expect(screen.getByText('Návrh je v trati.')).toBeVisible()
    press('Vrátit')
    expect(latest().legs.map(({ along }) => along)).toEqual(['straight', 'straight'])
    // Taken back, it has nothing more to say.
    expect(screen.queryByText('Návrh je v trati.')).toBeNull()
    expect(button('Zpět')).toBeDisabled()
  })

  it('leaves the course alone when a suggestion is refused, by its button and by Escape', async () => {
    const { onDraft } = openDrawing({ initial: through([A, B, C]) })
    press(SUGGEST)
    await screen.findByText(/^Návrh změní/)
    press('Zrušit')
    expect(screen.queryByText(/^Návrh změní/)).toBeNull()
    press(SUGGEST)
    await screen.findByText(/^Návrh změní/)
    fireEvent.keyDown(document.body, { key: 'Escape' })
    expect(screen.queryByText(/^Návrh změní/)).toBeNull()
    expect(drawn('course-suggested')).toEqual([])
    expect(onDraft).not.toHaveBeenCalled()
  })

  it('always says what the suggestion would change in the course as it is now', async () => {
    const { latest } = openDrawing({ initial: through([A, B, C]) })
    press(SUGGEST)
    await screen.findByText(/^Návrh změní 2 úseky/)
    fireEvent.click(row('SP → TP 1'))
    press(/^Rovně/) // his own choice now
    expect(screen.getByText(/^Návrh změní 1 úsek,/)).toBeVisible()
    press('Použít návrh')
    expect(latest().legs.map(({ along }) => along)).toEqual(['straight', 'road'])
  })

  // 2026-12-31: a suggestion replaced legs chosen by hand, although the manual says it does not.
  it('suggests only for the legs the user has not chosen himself', async () => {
    const { latest } = openDrawing({ initial: through([A, B, C, D]) })
    fireEvent.click(row('SP → TP 1'))
    await offered(RIVER)
    press(/^Rovně/) // straight already, and now by his choice
    expect(button('Zpět')).toBeDisabled()
    press(SUGGEST)
    expect(await screen.findByText(/Vámi vybrané úseky a úseky ze souboru zůstanou\./)).toBeVisible()
    press('Použít návrh')
    expect(latest().legs.map(({ along, chosen }) => [along, chosen])).toEqual([['straight', true], ['road', undefined], ['straight', undefined]])
  })
  it('does not search at all when every leg is chosen, and says why', () => {
    const { network } = openDrawing({ initial: through([A, B, C], { 0: { along: 'own' }, 1: { chosen: true } }) })
    const before = network.read.mock.calls.length
    press(SUGGEST)
    expect(screen.getByText(/není co navrhovat/)).toBeVisible()
    expect(network.read.mock.calls.length).toBe(before)
  })

  // 2026-12-31: the track of the file, chosen again, came back with a corridor it never had.
  it('gives a leg of the file back as the file had it', async () => {
    const { latest } = openDrawing({ initial: through([A, B, C], { 0: { along: 'own', scenic: true } }) })
    fireEvent.click(row('SP → TP 1'))
    fireEvent.click(await offered(RIVER))
    fireEvent.click(button(/^Rovně/))
    expect(latest().legs[0]).toMatchObject({ along: 'straight', scenic: false })
    fireEvent.click(button(/^Jak je v souboru/))
    expect(latest().legs[0]).toMatchObject({ along: 'own', scenic: true })
  })

  it('does not let a stopped suggestion change the course', async () => {
    const network = smallNetwork()
    network.hold()
    const { onDraft } = openDrawing({ initial: through([A, B, C]) }, network)
    press(SUGGEST)
    press('Zrušit')
    fireEvent.click(row('SP → TP 1'))
    network.release()
    await offered(RIVER)
    // Now the ways of all legs are known, which is what the suggestion was waiting for.
    fireEvent.click(row('TP 1 → FP'))
    await offered(ROAD)
    expect(onDraft).not.toHaveBeenCalled()
    expect(screen.queryByText(/^Návrh změní/)).toBeNull()
  })

  it('does not add a point to a course opened only to look at it', () => {
    const { onDraft } = openDrawing({ initial: { ...through([A, B, C]), course: 'abc' } })
    clickMap(D)
    expect(onDraft).not.toHaveBeenCalled()
    expect(button('Použít změnu')).toBeVisible()
    press('Přidávat body')
    clickMap(D)
    expect(onDraft).toHaveBeenCalledTimes(1)
  })

  it('shows the whole course at first, also a way that goes around farther than its points', () => {
    const north: [number, number] = [15.08, 50.3]
    openDrawing({ initial: through([A, B, C], { 0: { along: 'own', line: [A, north, B] } }) })
    expect(fakeMap.start).toMatchObject({ bounds: [A, [C[0], north[1]]] })
    press('Ukázat celou trať')
    expect(fakeMap.fitBounds).toHaveBeenCalledWith([A, [C[0], north[1]]], expect.anything())
  })

  // 2026-12-31: a map that began with a style of Mapbox had no letters after a change to another.
  it('draws the letters of its labels itself, also over a style of Mapbox', () => {
    setProviderToken('mapbox', 'made-up')
    openDrawing({ mapStyleId: 'mapbox-streets' })
    expect(fakeMap.style).toBe('mapbox://styles/mapbox/streets-v12')
    expect(fakeMap.font).toMatch(/Arial/)
    setProviderToken('mapbox', null)
  })

  // 2026-12-31: a change has to keep clear of the photos, and the line hid those beside it.
  it('draws the photos over the course', () => {
    openDrawing({ initial: through([A, B, C]), photos: [{ id: 'a', lng: A[0], lat: A[1], label: 'A' }] })
    const order = () => Array.from(document.querySelectorAll('[data-layer]'), (layer) => layer.getAttribute('data-layer'))
    expect(drawn('course-photos')).toHaveLength(1)
    expect(order().indexOf('course-photos-dot')).toBeGreaterThan(order().indexOf('course-line-open'))
  })

  it('keeps the drawing when the course could not be used', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let refuse: (error: Error) => void = () => {}
    const onApply = vi.fn(() => new Promise((_resolve, reject) => { refuse = reject }))
    openDrawing({ initial: through([A, B, C]), onApply })
    press(APPLY)
    // The wait is seen, and a second press starts nothing.
    press('Připravuji trať…')
    expect(onApply).toHaveBeenCalledTimes(1)
    expect(button('Zavřít')).toBeDisabled()
    await act(async () => refuse(new Error('full')))
    expect(screen.getByText('Trať se nepodařilo použít. Kresba zůstala, jak byla.')).toBeVisible()
    expect(rows()).toHaveLength(5)
  })

  // Found by a review on 2026-12-31: a point clicked right after the button was in neither the
  // course nor a draft, because the drawing closed over it.
  it('takes no change while the course is being used, and goes on when it could not be', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    let refuse: (error: Error) => void = () => {}
    const { onDraft, onApply } = openDrawing({ onApply: vi.fn(() => new Promise((_resolve, reject) => { refuse = reject })) })
    ;[A, B, C].forEach((place) => clickMap(place))
    press('Zpět')
    clickMap(C)
    const calls = onDraft.mock.calls.length
    press(APPLY)
    const map = screen.getByRole('region', { name: /^Mapa pro kreslení/ }), list = screen.getByRole('list')
    expect([map, list].map((one) => one.closest('[inert]') !== null)).toEqual([true, true])
    for (const name of ['Zpět', 'Znovu', 'Přidávat body', SUGGEST, 'Pravidla: vypnuto']) expect(button(name)).toBeDisabled()
    // A point already held, or a key, gets past an inert map.
    clickMap(D)
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(rows()).toHaveLength(5)
    expect(onDraft).toHaveBeenCalledTimes(calls)
    await act(async () => refuse(new Error('full')))
    expect(onApply).not.toHaveBeenCalled()
    expect(list.closest('[inert]')).toBeNull()
    clickMap(D)
    expect(rows()).toHaveLength(7)
  })

  it('does not let a suggestion change the course that is being used', async () => {
    const network = smallNetwork()
    network.hold()
    const onApply = vi.fn(() => new Promise(() => {}))
    const { onDraft } = openDrawing({ initial: through([A, B, C]), onApply }, network)
    press(SUGGEST)
    press(APPLY)
    expect(screen.queryByText(/^Hledám cesty podél mapy/)).toBeNull()
    network.release()
    await act(async () => { await new Promise((done) => setTimeout(done, 300)) })
    expect(onDraft).not.toHaveBeenCalled()
  })
})

describe('the keyboard alone', () => {
  it('draws a course from an empty map and uses it', async () => {
    const { latest, onApply } = openDrawing()
    const add = button('Přidat bod doprostřed mapy')
    act(() => add.focus())
    expect(screen.getByTestId('crosshair')).toBeVisible()
    fakeMap.centre = A
    fireEvent.click(add)
    fireEvent.keyDown(add, { key: 'ArrowRight' })
    fireEvent.click(add)
    fireEvent.keyDown(add, { key: 'ArrowUp' })
    fireEvent.click(add)
    expect(latest().points.map(({ at }) => at.map((degrees) => Number(degrees.toFixed(3))))).toEqual([[15.03, 50.05], [15.13, 50.05], [15.13, 50.15]])
    fireEvent.click(row('TP 1'))
    fakeMap.centre = B
    press('Přesunout bod na střed')
    expect(latest().points[1].at).toEqual(B)
    fireEvent.click(row('SP → TP 1'))
    fireEvent.click(await offered(RIVER))
    expect(said()).toMatch(/^Řeka, 10,0\s?km\. Úsek je teď bez koridoru/)
    press(APPLY)
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1))
  })
})

describe('a way that is not there', () => {
  /** SP to TP 1 along the river; then TP 1 moves to where no river leads. */
  async function loseTheRiver() {
    const opened = openDrawing({ initial: through([A, B, C]) })
    fireEvent.click(row('SP → TP 1'))
    fireEvent.click(await offered(RIVER))
    fireEvent.click(row('TP 1'))
    fakeMap.centre = D
    press('Přesunout bod na střed')
    await waitFor(() => expect(opened.latest().legs[0].state).toBe('lost'))
    return opened
  }

  it('is announced, gives the corridor back, and blocks the course until it is settled', async () => {
    const { latest, onApply } = await loseTheRiver()
    expect(said()).toBe('Úsek SP → TP 1: TP 1 neleží na řece. Vyberte jinou cestu, nebo bod posuňte.')
    expect(latest().legs[0]).toMatchObject({ scenic: false, line: [A, D] })
    press(APPLY)
    expect(onApply).not.toHaveBeenCalled()
    const box = screen.getByRole('group', { name: 'Než trať použijete' })
    expect(document.activeElement).toBe(box)
    expect(box).toHaveTextContent('SP → TP 1 TP 1 neleží na řece')
    press('Nechat rovně úsek SP → TP 1')
    expect(latest().legs[0]).toMatchObject({ along: 'straight', state: 'done', scenic: false })
    expect(screen.queryByRole('group', { name: 'Než trať použijete' })).toBeNull()
    press(APPLY)
    await waitFor(() => expect(onApply).toHaveBeenCalledTimes(1))
  })

  it('can be kept straight for all legs at once', async () => {
    const lost = { along: 'rail', state: 'searching', scenic: true } as const
    const { latest } = openDrawing({ initial: through([A, B, C], { 0: lost, 1: lost }) })
    await waitFor(() => expect(latest().legs.map(({ state }) => state)).toEqual(['lost', 'lost']))
    press('Nechat rovně všechny')
    expect(latest().legs.map(({ along, state }) => [along, state])).toEqual([['straight', 'done'], ['straight', 'done']])
  })

  it('comes back by a step back, without another search', async () => {
    const { latest } = await loseTheRiver()
    press('Zpět')
    expect(latest().legs[0]).toMatchObject({ along: 'water', state: 'done', scenic: true })
    expect(latest().legs[0].line).toContainEqual(RIVER_BEND)
  })
})

describe('the searches', () => {
  it('of a draft that was cut short begin again when it opens', async () => {
    const { latest } = openDrawing({ initial: through([A, B, C], { 0: WATER_LEG, 1: { along: 'road', state: 'noData', scenic: true } }) })
    // The course cannot be used in the meantime.
    expect(button(APPLY)).toHaveAttribute('aria-disabled', 'true')
    await waitFor(() => expect(latest().legs.map(({ along, state }) => [along, state])).toEqual([['water', 'done'], ['road', 'done']]))
    expect(button(APPLY)).toHaveAttribute('aria-disabled', 'false')
  })

  it('do not put a late answer to a leg that has moved', async () => {
    const network = smallNetwork()
    network.hold()
    const { latest } = openDrawing({ initial: through([A, B, C], { 0: WATER_LEG }) }, network)
    fireEvent.click(row('TP 1'))
    fakeMap.centre = D
    press('Přesunout bod na střed')
    network.release()
    await waitFor(() => expect(latest().legs[0].state).toBe('lost'))
    expect(latest().legs[0].line).toEqual([A, D])
  })

  it('take a click between two of them', async () => {
    const network = smallNetwork()
    network.hold()
    const { latest } = openDrawing({ initial: through([A, B, C], { 0: WATER_LEG, 1: { along: 'road', state: 'searching', scenic: true } }) }, network)
    clickMap(D)
    expect(latest().points).toHaveLength(4)
    network.release()
    await waitFor(() => expect(latest().legs.map(({ along, state }) => [along, state])).toEqual([['water', 'done'], ['road', 'done'], ['straight', 'done']]))
  })

  it('outside the data say that only straight legs go there', async () => {
    openDrawing({ initial: through([ABROAD, [19.1, 47.6], [19.2, 47.4]]) })
    fireEvent.click(row('SP → TP 1'))
    expect(await screen.findByText('Mimo Česko nemáme data, úsek může vést jen rovně.')).toBeVisible()
    expect(within(screen.getByRole('group', { name: /^Kudy povede/ })).getAllByRole('button')).toHaveLength(1)
  })
})

describe('map data that do not come', () => {
  it('leave the leg open and named, and a retry finds the way', async () => {
    const network = smallNetwork()
    network.breakFiles('water', 'unreachable')
    const { latest } = openDrawing({ initial: through([A, B, C], { 0: WATER_LEG }) }, network)
    expect(await screen.findByText('Mapová data se nenačetla. Kreslit můžete dál.')).toBeVisible()
    expect(screen.getByRole('group', { name: 'Než trať použijete' })).toHaveTextContent('SP → TP 1 Mapová data se nenačetla')
    expect(button(APPLY)).toHaveAttribute('aria-disabled', 'true')
    network.mend()
    press('Zkusit znovu')
    await waitFor(() => expect(latest().legs[0]).toMatchObject({ state: 'done', along: 'water', scenic: true }))
    expect(screen.queryByText(/^Mapová data se nenačetla/)).toBeNull()
  })

  it('are tried again when the network is back', async () => {
    const network = smallNetwork()
    network.breakFiles('water', 'unreachable')
    const { latest } = openDrawing({ initial: through([A, B, C], { 0: WATER_LEG }) }, network)
    await screen.findByText('Mapová data se nenačetla. Kreslit můžete dál.')
    network.mend()
    act(() => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(latest().legs[0].state).toBe('done'))
  })

  it('because the app was updated lead to saving and loading the page anew', async () => {
    const network = smallNetwork()
    network.breakFiles('water', 'missing')
    const { onDraft, reload } = openDrawing({ initial: through([A, B, C]) }, network)
    clickMap(D)
    await screen.findByText('Aplikace byla mezitím aktualizována.')
    expect(screen.queryByRole('button', { name: 'Zkusit znovu' })).toBeNull()
    onDraft.mockResolvedValueOnce(false)
    press('Uložit a načíst znovu')
    expect(await screen.findByText(/^Stránka se znovu nenačetla: práci se nepodařilo uložit/)).toBeVisible()
    expect(reload).not.toHaveBeenCalled()
    press('Uložit a načíst znovu')
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1))
    expect(onDraft.mock.lastCall![0].points).toHaveLength(4)
  })

  // 2026-12-31: the page was loaded over photos that were still being imported.
  it('wait with the new page until the app has stored everything, and stay when it cannot', async () => {
    const network = smallNetwork()
    network.breakFiles('water', 'missing')
    let end: (isSaved: boolean) => void = () => {}
    openDrawing({ initial: through([A, B, C]), reload: () => new Promise<boolean>((resolve) => { end = resolve }) }, network)
    fireEvent.click(row('SP → TP 1'))
    await screen.findByText('Aplikace byla mezitím aktualizována.')
    press('Uložit a načíst znovu')
    await waitFor(() => expect(button('Ukládám…')).toBeDisabled())
    clickMap(D)
    expect(rows()).toHaveLength(5)
    await act(async () => end(false))
    expect(screen.getByText('Stránka se znovu nenačetla: práci se nepodařilo uložit, nebo se načítání zastavilo.')).toBeVisible()
    expect(button('Uložit a načíst znovu')).toBeEnabled()
  })

  it('make no unhandled error of a draft that cannot be stored', async () => {
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    openDrawing({ onDraft: () => Promise.reject(new Error('disk full')) })
    clickMap(A)
    await waitFor(() => expect(log).toHaveBeenCalledWith('[drawing] the draft was not saved:', expect.any(Error)))
  })
})

describe('the rules', () => {
  it('are off at first, and warn only when chosen', async () => {
    const { latest } = openDrawing({ initial: through([A, B, C]) })
    expect(screen.queryByText(/^Krátk/)).toBeNull()
    press('Pravidla: vypnuto')
    expect(button('Nehlídat')).toHaveAttribute('aria-pressed', 'true')
    press('Přesné létání')
    press('Hotovo')
    expect(latest().rules).toEqual({ kind: 'fai', discipline: 'precision' })
    expect(screen.getByText(/^Krátká trať: 9,0 NM, nejméně 60/)).toBeVisible()
    // A warning is no obstacle.
    expect(button(APPLY)).toHaveAttribute('aria-disabled', 'false')
  })
})

describe('the languages', () => {
  it('changes with the app', () => {
    localStorage.setItem('app-locale', 'en')
    openDrawing({ initial: through([A, B, C]) })
    expect(button('Use this course')).toBeVisible()
    expect(row('SP → TP 1')).toHaveTextContent(/^SP → TP 1Straightheading \d{3}°7\.5\s?km/)
  })
})
