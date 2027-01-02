// 2027-01-01: a way is offered only between points that lie on a line, and a click on a map of
// the whole country hardly ever does. Without this the offer was gone and nobody said why.

import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { distanceM, type CourseDrawing, type LngLat } from '@airq/shared-route-network'
import { clickMap, drawn, fakeMap, resetFakeMap } from './support/fakeMap'
import { button, offered, openDrawing, press, row, rows, said, through } from './support/screen'
import { A, B, C, D, RIVER_BEND, smallNetwork } from './support/smallNetwork'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

const SUGGEST = 'Vést\u00a0podél mapy'
const OLDER = 'Úseky ze starší verze, které začínají nebo končí mimo svou čáru, nechávám, jak jsou.'
const north = ([lng, lat]: LngLat, metres: number): LngLat => [lng, lat + metres / 111_195]
/** Beyond both ends of the river: 200 m west of its start, and 100 m east of its end. */
const WEST: LngLat = [A[0] - 0.0028, A[1]], EAST: LngLat = [B[0] + 0.0014, B[1]]
/** A road that never meets the river. */
const ROAD_APART: LngLat[] = [C, D]
const leg = (name: string) => row(name).parentElement!
const open = (name: string) => fireEvent.click(row(name))
const moves = (name: string) => within(leg(name)).getAllByRole('button').map((one) => one.textContent!).filter((text) => text.startsWith('Posunout'))
const targets = () => screen.queryAllByTestId('target').map((one) => [one.dataset.onto, one.closest('[data-at]')!.getAttribute('data-at')])
/** What a mouse or a finger does when it comes over a button. */
const point = (name: RegExp, type: 'pointerover' | 'pointerout', pointerType = 'mouse') =>
  act(() => { button(name).dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true }), { pointerType })) })

describe('a leg whose points lie on nothing', () => {
  it('says why, and one button puts both points on the river and the leg along it, in one step', async () => {
    const { latest, onDraft } = openDrawing({ initial: through([WEST, EAST, C]) })
    open('SP → TP 1')
    const both = await offered(/^Posunout oba body na řeku/)
    expect(both).toHaveTextContent(/^Posunout oba body na řeku \(200\sm\sa\s100\sm\)$/)
    expect(leg('SP → TP 1')).toHaveTextContent('SP ani TP 1 neleží na řece')
    expect(screen.queryByRole('button', { name: /^Řeka/ })).toBeNull()
    // Nothing moves by itself.
    expect(onDraft).not.toHaveBeenCalled()

    fireEvent.click(both)
    expect(said()).toMatch(/^SP posunut o 200\sm a TP 1 o 100\sm na řeku\. /)
    expect(latest().points.map(({ at }) => at)).toEqual([A, B, C])
    expect(latest().legs[0]).toMatchObject({ along: 'water', chosen: true })
    expect(row('SP → TP 1')).toHaveFocus()
    await waitFor(() => expect(latest().legs[0].state).toBe('done'))
    expect(latest().legs[0].line).toContainEqual(RIVER_BEND)
    expect(button(/^Řeka/)).toHaveAttribute('aria-pressed', 'true')
    // The next leg has come with its point, straight as it was.
    expect(latest().legs[1]).toMatchObject({ along: 'straight', line: [B, C] })

    const note = screen.getByText(/^SP posunut o 200\sm a TP 1 o 100\sm na řeku\. /, { selector: 'p' }).closest('.MuiStack-root')!.parentElement!
    const back = within(note as HTMLElement).getByRole('button', { name: 'Zpět' })
    act(() => back.focus())
    fireEvent.click(back)
    expect(latest()).toMatchObject({ points: [{ at: WEST }, { at: EAST }, { at: C }], legs: [{ along: 'straight', state: 'done' }, { along: 'straight' }] })
    expect(within(screen.getByRole('toolbar')).getByRole('button', { name: 'Zpět: není co' })).toBeDisabled()
    expect(screen.queryByText(/posunut o/, { selector: 'p' })).toBeNull()
    // The button went away with what it took back, and until 2027-01-01 the focus with it.
    expect(row('SP → TP 1')).toHaveFocus()
  })

  it('moves only the point that is off', async () => {
    const { latest } = openDrawing({ initial: through([A, EAST, C]) })
    open('SP → TP 1')
    fireEvent.click(await offered(/^Posunout TP 1 na řeku \(100\sm\)$/))
    expect(latest().points.map(({ at }) => at)).toEqual([A, B, C])
    expect(screen.getByText(/^TP 1 posunut o 100\sm na řeku\. /, { selector: 'p' })).toBeVisible()
  })

  it('shows on the map where the points would go, to a mouse and to the keyboard, before anything is pressed', async () => {
    const { onDraft } = openDrawing({ initial: through([WEST, EAST, C]) })
    open('SP → TP 1')
    const name = /^Posunout oba body na řeku/, goal = [['water', '15.030 50.050'], ['water', '15.130 50.070']]
    await offered(name)
    expect([targets(), drawn('course-move')]).toEqual([[], []])
    point(name, 'pointerover')
    expect(targets()).toEqual(goal)
    expect(drawn('course-move').map(({ geometry }) => geometry.coordinates)).toEqual([[WEST, A], [EAST, B]])
    point(name, 'pointerout')
    expect(targets()).toEqual([])
    // A finger never leaves, so its mark would stay.
    point(name, 'pointerover', 'touch')
    expect(targets()).toEqual([])
    const one = button(name), matches = one.matches.bind(one)
    // jsdom does not know how the focus came.
    one.matches = (selector: string) => selector === ':focus-visible' || matches(selector)
    act(() => one.focus())
    expect(targets()).toEqual(goal)
    act(() => one.blur())
    expect(targets()).toEqual([])
    expect(onDraft).not.toHaveBeenCalled()
    act(() => one.focus())
    fireEvent.click(one)
    expect(targets()).toEqual([])
  })

  it('has two steps in sight, the nearest first, and the rest behind a button', async () => {
    // North of the river: a lane at 100 m, a road at 300 m, a railway at 500 m and a power line at 700 m.
    const beside = (metres: number) => [north(A, metres), north(B, metres)]
    const network = smallNetwork({ water: [north(A, -900), north(B, -900)], lane: beside(100), road: beside(300), rail: beside(500), power: beside(700) })
    openDrawing({ initial: through([A, B, C]) }, network)
    open('SP → TP 1')
    await offered(/^Posunout oba body na silnici/)
    expect(moves('SP → TP 1')).toEqual([expect.stringMatching(/na silnici/), expect.stringMatching(/na polní cestu/)])
    // One reason for both, not one for each.
    expect(within(leg('SP → TP 1')).getAllByText(/neleží/).map((one) => one.textContent)).toEqual(['SP ani TP 1 neleží na silnici ani na polní cestě'])
    const more = button('Další možnosti (3)')
    expect(more).toHaveAttribute('aria-expanded', 'false')
    fireEvent.click(more)
    expect(moves('SP → TP 1').map((text) => text.replace(/^Posunout oba body (na .*) \(.*$/, '$1'))).toEqual(['na silnici', 'na polní cestu', 'na železnici', 'na vedení', 'na řeku'])
    expect(screen.getByText('SP ani TP 1 neleží na silnici, na polní cestě, na železnici, na vedení ani na řece')).toBeVisible()
    press('Méně možností')
    expect(moves('SP → TP 1')).toHaveLength(2)
  })

  it('shows a third one as well, because a button hiding only that is as high', async () => {
    const network = smallNetwork({ water: [north(A, 100), north(B, 100)], road: [north(A, 300), north(B, 300)], rail: [north(A, 500), north(B, 500)] })
    openDrawing({ initial: through([A, B, C]) }, network)
    open('SP → TP 1')
    await offered(/^Posunout oba body na silnici/)
    expect(moves('SP → TP 1')).toHaveLength(3)
    expect(screen.queryByRole('button', { name: /^Další možnosti/ })).toBeNull()
  })

  it('keeps them all behind a button when it can go along something already', async () => {
    const network = smallNetwork({ rail: [north(A, 400), north(B, 400)] })
    openDrawing({ initial: through([A, B, C]) }, network)
    open('SP → TP 1')
    await offered(/^Řeka/)
    expect(moves('SP → TP 1')).toEqual([])
    expect(leg('SP → TP 1')).not.toHaveTextContent('neleží')
    fireEvent.click(await offered(/^Jiné cesty po posunutí bodu \(1\)$/))
    expect(moves('SP → TP 1')).toEqual([expect.stringMatching(/^Posunout oba body na železnici/)])
  })

  it('says once that there is nothing near, and of which point', async () => {
    openDrawing({ initial: through([A, D, C]) })
    open('SP → TP 1')
    expect(await screen.findByText('Do 1 km od TP 1 není silnice, polní cesta, železnice, řeka ani vedení.')).toBeVisible()
    expect(moves('SP → TP 1')).toEqual([])
    // SP is at the river and FP at the road.
    cleanup()
    openDrawing({ initial: through([A, C, D]) }, smallNetwork({ road: ROAD_APART }))
    open('SP → TP 1')
    expect(await screen.findByText('Do 1 km od obou bodů jsem nenašel nic společného, podél čeho by úsek mohl vést.')).toBeVisible()
  })

  // Seen on a picture of the screen on 2027-01-01: the button put both points on power lines that
  // never meet, so the leg lost its way and the points had moved for nothing.
  it('offers no step to lines that do not lead from one point to the other', async () => {
    const network = smallNetwork({ water: [D, north(D, 50)], road: [north(A, 300), north(B, 300)], rail: [[north(A, 100), north(A, 2000)], [north(B, 100), north(B, 2000)]] })
    openDrawing({ initial: through([A, B, C]) }, network)
    open('SP → TP 1')
    await offered(/^Posunout oba body na silnici/)
    expect(moves('SP → TP 1')).toHaveLength(1)
    expect(leg('SP → TP 1')).not.toHaveTextContent('železnici')
  })

  // Found by a review on 2027-01-01: only the nearest line of each kind was tried, so a siding at
  // 100 m hid the railway that goes through at 300 m, and the app said there was nothing.
  it('goes on to the next railway when the nearest one leads nowhere', async () => {
    const network = smallNetwork({ water: [D, north(D, 50)], road: [D, north(D, 50)], rail: [[north(A, 100), north(A, 130)], [north(A, 300), north(B, 300)]] })
    const { latest } = openDrawing({ initial: through([A, B, C]) }, network)
    open('SP → TP 1')
    fireEvent.click(await offered(/^Posunout oba body na železnici \(300\sm\sa\s286\sm\)$/))
    await waitFor(() => expect(latest().legs[0]).toMatchObject({ along: 'rail', state: 'done' }))
  })

  // Found by a review on 2027-01-01: only the four shortest pairs were tried, and the through
  // railway behind a stub at both ends was none of them.
  it('finds the one railway that joins both points among the stubs around them', async () => {
    const around = (place: LngLat) => [[north(place, 100), north(place, 130)], [north(place, 650), north(place, 680)]]
    const network = smallNetwork({ water: [D, north(D, 50)], road: [D, north(D, 50)], rail: [...around(A), ...around(B), [north(A, 600), north(B, 600)]] })
    const { latest } = openDrawing({ initial: through([A, B, C]) }, network)
    open('SP → TP 1')
    fireEvent.click(await offered(/^Posunout oba body na železnici \(600\sm\sa\s\d+\sm\)$/))
    await waitFor(() => expect(latest().legs[0]).toMatchObject({ along: 'rail', state: 'done' }))
  })

  // The search also refuses a way that is much too long, so "no railway joins them" would be more than is known.
  it('says that no suitable way leads there when both points lie on a railway that goes far around', async () => {
    const network = smallNetwork({ water: [D, north(D, 50)], road: [D, north(D, 50)], rail: [A, [15.01, 50.19], [15.18, 50.19], B] })
    openDrawing({ initial: through([A, B, C]) }, network)
    open('SP → TP 1')
    expect(await screen.findByText('Podél železnice mezi oběma body vhodná cesta nevede')).toBeVisible()
    expect(leg('SP → TP 1')).not.toHaveTextContent('neleží')
    expect(moves('SP → TP 1')).toEqual([])
  })
})

describe('a neighbouring leg that follows something else', () => {
  const ROAD_BESIDE: LngLat[] = [north(B, 200), C]
  const along = { along: 'water', scenic: true, line: [A, RIVER_BEND, B] } as Partial<CourseDrawing['legs'][number]>

  it('is named under the button before it loses its way, and has the reason afterwards', async () => {
    const { latest } = openDrawing({ initial: through([A, B, C], { 0: along }) }, smallNetwork({ road: ROAD_BESIDE }))
    open('TP 1 → FP')
    const move = await offered(/^Posunout TP 1 na silnici \(200\sm\)$/)
    expect(move).toHaveAccessibleDescription('Úsek SP → TP 1 tím přijde o svou cestu podél řeky.')
    fireEvent.click(move)
    await waitFor(() => expect(latest().legs.map(({ along, state }) => [along, state])).toEqual([['water', 'lost'], ['road', 'done']]))
    expect(screen.getByRole('group', { name: 'Než trať použijete' })).toHaveTextContent('SP → TP 1 TP 1 neleží na řece')
    expect(said()).toBe('Úsek TP 1 → FP: cesta nalezena, 9,0\u00a0km')
    // One step back and both are as they were, without another search.
    fireEvent.keyDown(window, { key: 'z', ctrlKey: true })
    expect(latest().legs).toMatchObject([{ along: 'water', state: 'done', line: along.line }, { along: 'straight' }])
  })

  // Found by a review on 2027-01-01: whether the neighbour finds its way again was guessed from
  // what it goes along, so a way was lost without a word, and a loss announced that never came.
  const states = ({ legs }: CourseDrawing) => legs.map(({ along: now, state }) => `${now} ${state}`)
  it.each<[string, Partial<CourseDrawing['legs'][number]>, Parameters<typeof smallNetwork>[0], string]>([
    ['a combination that ends on a power line', { along: 'mix', line: [A, [15.08, 50.03], B] },
      { water: [D, north(D, 50)], power: [A, [15.08, 50.03], B], road: ROAD_BESIDE }, 'čar z mapy'],
    ['the same road, whose other end an older version left off it', { along: 'road', line: [A, north(A, 600), north(B, 200), B] },
      { road: [north(A, 600), north(B, 200), C] }, 'silnice'],
  ])('is named also when it goes along %s', async (_name, old, lines, of) => {
    const { latest } = openDrawing({ initial: through([A, B, C], { 0: { scenic: true, ...old } as typeof old }) }, smallNetwork(lines))
    open('TP 1 → FP')
    await waitFor(() => expect(screen.queryByText('Hledám cesty…')).toBeNull())
    const more = screen.queryByRole('button', { name: /^Jiné cesty/ })
    if (more) fireEvent.click(more)
    const move = button(/^Posunout TP 1 na silnici/)
    expect(move).toHaveAccessibleDescription(`Úsek SP → TP 1 tím přijde o svou cestu podél ${of}.`)
    fireEvent.click(move)
    await waitFor(() => expect(states(latest())).toEqual([`${old.along} lost`, 'road done']))
  })
  it('is not named when it finds its way again: the point moves along its river to a bridge', async () => {
    const start: LngLat = [15.03, 50.05], beside: LngLat = [15.1286, 50.05]
    const network = smallNetwork({ water: [start, [15.14, 50.05]], road: [[15.13, 50.04], [15.13, 50.06], C] })
    const { latest } = openDrawing({ initial: through([start, beside, C], { 0: { along: 'water', scenic: true, line: [start, [15.08, 50.05], beside] } as Partial<CourseDrawing['legs'][number]> }) }, network)
    open('TP 1 → FP')
    fireEvent.click(await offered(/^Jiné cesty/))
    const move = button(/^Posunout TP 1 na silnici/)
    expect(move).not.toHaveAccessibleDescription()
    expect(leg('TP 1 → FP')).not.toHaveTextContent('přijde o svou cestu')
    fireEvent.click(move)
    await waitFor(() => expect(states(latest())).toEqual(['water done', 'road done']))
  })
})

// 2027-01-01: choosing a way says that the leg has no corridor now, and the button that moves
// its points takes the corridor as well, but did not say so.
describe('the corridor of a leg whose points were moved onto a line', () => {
  it('is said to be gone, in the list and to a screen reader', async () => {
    const { latest } = openDrawing({ initial: through([WEST, EAST, C]) })
    open('SP → TP 1')
    fireEvent.click(await offered(/^Posunout oba body na řeku/))
    const text = /^SP posunut o 200\sm a TP 1 o 100\sm na řeku\. Úsek je teď bez koridoru, protože vede podle mapy\.$/
    expect(screen.getByText(text, { selector: 'p' })).toBeVisible()
    expect(said()).toMatch(text)
    expect(latest().legs[0].scenic).toBe(true)
  })
  it('is not mentioned when it stays as it was', async () => {
    const START = north(A, 600)
    openDrawing({ initial: through([START, B, C], { 0: { along: 'water', scenic: true, line: [START, A, RIVER_BEND, B] } as Partial<CourseDrawing['legs'][number]> }) })
    open('SP → TP 1')
    fireEvent.click(await offered(/^Posunout SP na řeku/))
    expect(said()).toMatch(/^SP posunut o \d+\sm na řeku\.$/)
  })
})

describe('a leg that lost its way', () => {
  const LOST = { along: 'water', state: 'lost', scenic: false } as const

  it('says which point is off the line, also in a course opened again, and the button puts it back', async () => {
    const { latest, onDraft } = openDrawing({ initial: through([A, EAST, C], { 0: LOST }) })
    const box = screen.getByRole('group', { name: 'Než trať použijete' })
    // Nobody has looked yet, so no more is said than is known.
    expect(box).toHaveTextContent('SP → TP 1 Podél řeky tento úsek vést nemůže')
    await waitFor(() => expect(box).toHaveTextContent('SP → TP 1 TP 1 neleží na řece'))
    expect(onDraft).not.toHaveBeenCalled()
    open('SP → TP 1')
    const move = await offered(/^Posunout TP 1 na řeku/)
    // The reason is there once, above the ways.
    expect(within(leg('SP → TP 1')).getAllByText(/neleží na řece/)).toHaveLength(1)
    expect(within(leg('SP → TP 1')).getByRole('button', { name: 'Nechat rovně' })).toBeVisible()
    fireEvent.click(move)
    await waitFor(() => expect(latest().legs[0]).toMatchObject({ along: 'water', state: 'done', scenic: true }))
    expect(screen.queryByRole('group', { name: 'Než trať použijete' })).toBeNull()
  })

  it('does not claim that the points are off when they are not', async () => {
    const network = smallNetwork({ rail: [A, [15.01, 50.19], [15.18, 50.19], B] })
    openDrawing({ initial: through([A, B, C], { 0: { ...LOST, along: 'rail' } }) }, network)
    await waitFor(() => expect(screen.getByRole('group', { name: 'Než trať použijete' })).toHaveTextContent('Podél železnice mezi oběma body vhodná cesta nevede'))
  })
})

// Version 2.31.17 went up to 4 km to a line, straight over the fields.
describe('a leg of an older version that begins off its line', () => {
  const START = north(A, 600)
  const old = { along: 'water', scenic: true, line: [START, A, RIVER_BEND, B] } as Partial<CourseDrawing['legs'][number]>

  it('stays as it is and says how far it goes straight', async () => {
    const { onDraft } = openDrawing({ initial: through([START, B, C], { 0: old }) })
    expect(screen.queryByText(/teprve potom podél/)).toBeNull()
    open('SP → TP 1')
    expect(await screen.findByText(/^Prvních 600\sm vede úsek rovně, teprve potom podél řeky\.$/)).toBeVisible()
    expect(button(/^Řeka/)).toHaveAttribute('aria-pressed', 'true')
    expect(rows()[1]).toMatch(/^SP → TP 1Řeka/)
    expect(onDraft).not.toHaveBeenCalled()
  })
  it('gets on its line by the same button, with the corridor the user gave it', async () => {
    const { latest } = openDrawing({ initial: through([START, B, C], { 0: { ...old, scenic: false } }) })
    open('SP → TP 1')
    // The river comes nearer than where the old leg went to it.
    fireEvent.click(await offered(/^Posunout SP na řeku \(\d+\sm\)$/))
    await waitFor(() => expect(latest().legs[0]).toMatchObject({ along: 'water', state: 'done', scenic: false }))
    expect(distanceM([latest().legs[0].line[0], START])).toBeLessThan(600)
    expect(screen.queryByText(/teprve potom podél/)).toBeNull()
  })
  it('can be made straight', async () => {
    const { latest } = openDrawing({ initial: through([START, B, C], { 0: old }) })
    open('SP → TP 1')
    await offered(/^Posunout SP na řeku/)
    press('Vést rovně celý úsek')
    expect(latest().legs[0]).toMatchObject({ along: 'straight', state: 'done', line: [START, B] })
  })
})

describe('"Vést podél mapy" with points on nothing', () => {
  it('moves none of them, says how many there are, and leads to the first leg where they can be moved', async () => {
    const { onDraft } = openDrawing({ initial: through([D, WEST, EAST]) })
    press(SUGGEST)
    const message = await screen.findByText(/^Nic vhodného jsem nenašel, trať zůstala stejná\. 3 body neleží na silnici, železnici, řece ani vedení, úseky odtud proto vedou jen rovně\. Body posunete u vybraného úseku\./)
    expect(message).toBeVisible()
    // A moment later: first the app tries where the steps lead.
    fireEvent.click(await offered(/^Ukázat úsek TP 1 → FP$/))
    expect(row('TP 1 → FP')).toHaveAttribute('aria-expanded', 'true')
    expect(row('TP 1 → FP')).toHaveFocus()
    expect(screen.queryByText(/^Nic vhodného/)).toBeNull()
    await offered(/^Posunout oba body na řeku/)
    expect(moves('TP 1 → FP')).toHaveLength(1)
    expect(onDraft).not.toHaveBeenCalled()
  })
  it('says the rule when every point lies on something, only not on the same', async () => {
    openDrawing({ initial: through([C, A, D]) }, smallNetwork({ road: ROAD_APART }))
    press(SUGGEST)
    expect(await screen.findByText('Nic vhodného jsem nenašel, trať zůstala stejná. Úsek vede podél silnice nebo řeky, jen když na ní leží oba jeho body.')).toBeVisible()
    expect(screen.queryByRole('button', { name: /^Ukázat úsek/ })).toBeNull()
  })
  // All four found by a review on 2027-01-01.
  it('leaves a leg of an older version as it is, even where nothing is found for it', async () => {
    const START = north(A, 600), old = { along: 'water', scenic: true, line: [START, A, RIVER_BEND, B] } as Partial<CourseDrawing['legs'][number]>
    const { onDraft } = openDrawing({ initial: through([START, B], { 0: old }) })
    press(SUGGEST)
    // It says so, for nothing else tells why this leg got no suggestion.
    expect(await screen.findByText(`Nic vhodného jsem nenašel, trať zůstala stejná. Úsek vede podél silnice nebo řeky, jen když na ní leží oba jeho body. ${OLDER}`)).toBeVisible()
    expect(screen.queryByRole('button', { name: 'Použít návrh' })).toBeNull()
    expect(onDraft).not.toHaveBeenCalled()
    cleanup()
    openDrawing({ initial: through([START, B, C], { 0: old }) })
    press(SUGGEST)
    expect(await screen.findByText(/^Návrh změní 1 úsek/)).toBeVisible()
    expect(screen.getByText(new RegExp(OLDER))).toBeVisible()
  })
  it('shows that it still looks for a leg to lead to, and reads the message once', async () => {
    const network = smallNetwork()
    openDrawing({ initial: through([D, WEST, EAST]) }, network)
    press(SUGGEST)
    const message = await screen.findByText(/^Nic vhodného jsem nenašel/), alert = message.closest('[role=alert]')!
    const trying = screen.getByRole('button', { name: 'Hledám, který úsek jde posunout…' })
    expect(trying).toBeDisabled()
    // What comes later is outside of what a screen reader reads as a whole with every change.
    expect(alert).not.toContainElement(trying)
    const text = alert.textContent
    expect(alert).not.toContainElement(await offered(/^Ukázat úsek TP 1 → FP$/))
    expect(alert.isConnected && alert.textContent === text).toBe(true)
    expect(screen.queryByRole('button', { name: /^Hledám, který/ })).toBeNull()
  })
  it('leads only to a leg that has a step to offer, not to one between railways that never meet', async () => {
    const network = smallNetwork({ water: [D, north(D, 50)], road: [north(B, 300), north(C, 300)], rail: [[north(A, 100), north(A, 2000)], [north(B, 100), north(B, 2000)]] })
    openDrawing({ initial: through([A, B, C]) }, network)
    press(SUGGEST)
    fireEvent.click(await offered(/^Ukázat úsek TP 1 → FP$/))
    await offered(/^Posunout oba body na silnici/)
    cleanup()
    const alone = smallNetwork({ water: [D, north(D, 50)], road: [D, north(D, 50)], rail: [[north(A, 100), north(A, 2000)], [north(B, 100), north(B, 2000)]] })
    openDrawing({ initial: through([A, B]) }, alone)
    press(SUGGEST)
    await screen.findByText(/^Nic vhodného jsem nenašel/)
    // Nothing tells that the tries have ended, so give them time.
    await act(async () => { await new Promise((resolve) => { setTimeout(resolve, 1500) }) })
    expect(screen.queryByRole('button', { name: /^Ukázat úsek/ })).toBeNull()
  })
  it('counts the points of the course as it is when the search ends', async () => {
    const network = smallNetwork()
    openDrawing({ initial: through([D, north(C, 5000), A]) }, network)
    network.hold()
    press(SUGGEST)
    fireEvent.click(row('SP'))
    press('Smazat')
    network.release()
    expect(await screen.findByText(/^Nic vhodného jsem nenašel, trať zůstala stejná\. 1 bod neleží/)).toBeVisible()
  })
  it('says it also beside what it did find', async () => {
    openDrawing({ initial: through([A, B, C, D]) })
    press(SUGGEST)
    expect(await screen.findByText(/^Návrh změní 2 úseky/)).toBeVisible()
    expect(screen.getByText(/1 bod neleží na silnici, železnici, řece ani vedení/)).toBeVisible()
  })
})

describe('from an empty map', () => {
  it('two clicks beside a river and one button make a leg along it, while adding goes on', async () => {
    const { latest } = openDrawing()
    clickMap(WEST)
    clickMap(EAST)
    fireEvent.click(await offered(/^Posunout oba body na řeku/))
    await waitFor(() => expect(latest().legs[0]).toMatchObject({ along: 'water', state: 'done' }))
    clickMap(C)
    expect(latest().points.map(({ at }) => at)).toEqual([A, B, C])
    // Now B lies on the road as well.
    fireEvent.click(await offered(/^Silnice/))
    expect(latest().legs.map(({ along }) => along)).toEqual(['water', 'road'])
    expect(fakeMap.sources.course).toBeDefined()
  })
  it('speaks English as well', async () => {
    localStorage.setItem('app-locale', 'en')
    openDrawing({ initial: through([WEST, EAST, C]) })
    open('SP → TP 1')
    fireEvent.click(await offered(/^Move both points to the river \(200\sm\sand\s100\sm\)$/))
    expect(said()).toMatch(/^SP moved 200\sm and TP 1 100\sm to the river\. /)
  })
})
