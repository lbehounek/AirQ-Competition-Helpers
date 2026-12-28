/**
 * The start page as the first step of one application (2026-12-28): it was a
 * separate menu that said nothing about the work done and offered every stored
 * competition as equal. The real page runs on the real storage code.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'

const NOW = 'comp-1790000000000-aaaaaa'
const OLD = 'comp-1780000000000-bbbbbb'
let opfs: MemoryDirectory
let uninstall: () => void
let container: HTMLElement
let root: Root

const competition = (id: string, name: string) => ({
  id, name, discipline: 'rally', createdAt: new Date().toISOString(), lastModified: new Date().toISOString(), photoCount: 0, isActive: id === NOW,
})
const putIndex = (competitions: object[], active: string | null) =>
  opfs.putText('competitions-index.json', JSON.stringify({ competitions, activeCompetitionId: active, version: 1 }))
const stored = async () => JSON.parse((await opfs.text('competitions-index.json'))!)

const until = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check() }, { timeout: 15_000 })
/** Mount the page with a fresh module graph: its storage object lives as long as the page. */
const openPage = async () => {
  vi.resetModules()
  const [{ default: App }, { I18nProvider }] = await Promise.all([import('../App'), import('../contexts/I18nContext')])
  await act(async () => root.render(<I18nProvider><App /></I18nProvider>))
  await until(() => expect(container.querySelector('main [role="status"]')).toBeNull())
}
const find = (selector: string) => container.querySelector<HTMLElement>(selector)!
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!
const click = (el: HTMLElement) => act(async () => el.click())
const type = (selector: string, value: string) => act(async () => {
  const input = container.querySelector<HTMLInputElement>(selector)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})

// The first import of Material UI takes seconds on a busy machine.
beforeAll(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await import('../App')
}, 60_000)
beforeEach(async () => {
  localStorage.clear()
  vi.spyOn(console, 'error').mockImplementation(() => {})
  opfs = new MemoryDirectory()
  uninstall = installOpfs(async () => opfs)
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  uninstall()
  vi.restoreAllMocks()
})

describe('start page', { timeout: 60_000 }, () => {
  it('starts a first visit with the form and locks the later steps', async () => {
    await openPage()
    expect(find('form')).not.toBeNull()
    expect(find('[data-step="map"]').hasAttribute('disabled')).toBe(true)
    expect(button('Začít umístěním fotek').disabled).toBe(true)
    await click(button('Precision'))
    await type('form input', ' Jarní rally ')
    await click(button('Začít umístěním fotek'))
    await until(() => expect(find('form').textContent).toContain('Zakládám soutěž…'))
    await vi.waitFor(async () => expect((await stored()).competitions).toMatchObject([{ name: 'Jarní rally', discipline: 'precision' }]))
  })

  it('says how far the competition is and which step comes next', async () => {
    await putIndex([competition(NOW, 'Plzeň')], NOW)
    await opfs.putText(`competitions/${NOW}/corridors/session.json`, JSON.stringify({
      geojson: { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: [[14, 50], [15, 51]] } }] },
      markers: [{ id: 'a', lng: 14.2, lat: 50.2 }, { id: 'b', lng: 14.4, lat: 50.4 }],
      noGpsPhotos: [{ photoId: 'c' }],
    }))
    await openPage()
    expect(find('h1').textContent).toBe('Plzeň')
    expect(find('[data-card="map"]').textContent).toMatch(/Trať je nahraná.*Fotek na mapě: 2.*Fotek bez polohy: 1.*Pokračovat/)
    expect(find('[data-card="map"] polyline')).not.toBeNull()
    expect(find('[data-card="editor"]').textContent).toMatch(/Zatím žádné fotky.*Otevřít/)
  })

  it('opens the competition even when its work cannot be summed up', async () => {
    await putIndex([competition(NOW, 'Plzeň')], NOW)
    const file = await opfs.putText(`competitions/${NOW}/corridors/session.json`, '{"mark')
    await openPage()
    expect(find('[data-card="map"]').textContent).toContain('Stav se nepodařilo načíst')
    expect(find('[data-card="map"]').hasAttribute('disabled')).toBe(false)
    expect(await opfs.text(`competitions/${NOW}/corridors/session.json`)).toBe('{"mark')
    expect(file).toBeDefined()
  })

  it('renames in the list and in the session, in the bar at once', async () => {
    await putIndex([competition(NOW, 'Plzeň')], NOW)
    await opfs.putText(`competitions/${NOW}/session.json`, JSON.stringify({ competition_name: 'Plzeň', mode: 'track', keep: 1 }))
    await openPage()
    await click(button('Přejmenovat'))
    await type('form input', 'Plzeň 2027')
    await click(button('Uložit název'))
    await until(() => expect(find('h1').textContent).toBe('Plzeň 2027'))
    expect(find('[data-step="home"]').textContent).toContain('Plzeň 2027')
    expect((await stored()).competitions[0].name).toBe('Plzeň 2027')
    expect(JSON.parse((await opfs.text(`competitions/${NOW}/session.json`))!)).toMatchObject({ competition_name: 'Plzeň 2027', keep: 1 })
  })

  it('keeps the typed name when it could not be stored', async () => {
    const file = await putIndex([competition(NOW, 'Plzeň')], NOW)
    await openPage()
    await click(button('Přejmenovat'))
    await type('form input', 'Plzeň 2027')
    file.readError = new DOMException('locked', 'NotReadableError')
    await click(button('Uložit název'))
    await until(() => expect(container.textContent).toContain('Změnu se nepodařilo uložit'))
    expect(container.querySelector<HTMLInputElement>('form input')!.value).toBe('Plzeň 2027')
  })

  it('keeps earlier competitions within reach and deletes only what was confirmed', async () => {
    await putIndex([competition(OLD, 'Loni'), competition(NOW, 'Letos')], NOW)
    await openPage()
    const older = find(`[data-competition="${OLD}"]`)
    expect(container.querySelector(`[data-competition="${NOW}"]`)).toBeNull()
    await click(older.querySelector<HTMLElement>('[aria-label^="Smazat"]')!)
    expect(document.querySelector('[role="dialog"]')!.textContent).toContain('Loni')
    await click(button('Zrušit'))
    expect((await stored()).competitions).toHaveLength(2)

    // The list waits for the whole load, which ends after the open competition is shown.
    await until(() => expect(find(`[data-competition="${OLD}"] button`).hasAttribute('disabled')).toBe(false))
    await click(find(`[data-competition="${OLD}"] button`))
    await until(() => expect(find('h1').textContent).toBe('Loni'))
    expect((await stored()).activeCompetitionId).toBe(OLD)
    expect(find(`[data-competition="${NOW}"]`)).not.toBeNull()
  })

  it('says that a new competition does not delete the current one', async () => {
    await putIndex([competition(NOW, 'Letos')], NOW)
    await openPage()
    await click(button('Začít novou soutěž'))
    expect(find('form').textContent).toContain('„Letos“ zůstane uložená')
    await click(button('Zrušit'))
    expect(find('h1').textContent).toBe('Letos')
  })
})
