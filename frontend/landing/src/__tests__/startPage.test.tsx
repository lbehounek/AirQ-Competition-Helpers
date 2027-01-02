/**
 * The start page as the first step of one application (2026-12-28): it was a
 * separate menu that said nothing about the work done and offered every stored
 * competition as equal. The real page runs on the real storage code.
 */
import fs from 'node:fs'
import path from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { createCompetitionTab } from '@airq/shared-storage'
import { FakeBrowser, installLocks } from '../../../shared-storage/__tests__/support/fakeBrowser'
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
  // 2027-01-02: a discipline this version does not know was shown and opened as a rally.
  it('names a competition of a newer version as such and opens no tool for it', async () => {
    await putIndex([{ ...competition(NOW, 'Pohár UL'), discipline: 'glider' }, { ...competition(OLD, 'Loni'), discipline: 'glider' }], NOW)
    await openPage()
    expect(find('h1').textContent).toBe('Pohár UL')
    expect(find('[data-testid="newer-version"]').textContent).toMatch(/Soutěž je z novější verze aplikace.*Načtěte stránku znovu/)
    expect(find('[data-card="map"]')).toBeNull()
    expect(find('[data-card="editor"]')).toBeNull()
    // Nothing to choose a discipline with: choosing one would make it a rally or a precision competition.
    expect(find('main [aria-pressed]')).toBeNull()
    expect(find('[data-step="map"]').getAttribute('aria-disabled')).toBe('true')
    await click(find('[data-step="map"]'))
    expect(find('h1').textContent).toBe('Pohár UL')
    await click(button('Starší soutěže (1)'))
    expect(find(`[data-competition="${OLD}"]`).textContent).toContain('z novější verze aplikace')
    expect((await stored()).competitions.map((c: { discipline: string }) => c.discipline)).toEqual(['glider', 'glider'])
  })

  it('starts a first visit with the form and locks the later steps', async () => {
    await openPage()
    expect(find('form')).not.toBeNull()
    expect(find('[data-step="map"]').getAttribute('aria-disabled')).toBe('true')
    expect(button('Začít tratí').disabled).toBe(true)
    await click(button('Přesné létání'))
    await type('form input', ' Jarní rally ')
    await click(button('Začít tratí'))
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
    expect(find('[data-card="map"]').textContent).toMatch(/Trať je hotová.*Fotek na mapě: 2.*Fotek bez polohy: 1.*Pokračovat/)
    expect(find('[data-card="map"] polyline')).not.toBeNull()
    expect(find('[data-card="editor"]').textContent).toMatch(/Zatím žádné fotky.*Otevřít/)
  })

  it('opens the competition even when its work cannot be summed up', async () => {
    await putIndex([competition(NOW, 'Plzeň')], NOW)
    const file = await opfs.putText(`competitions/${NOW}/corridors/session.json`, '{"mark')
    await openPage()
    expect(find('[data-card="map"]').textContent).toContain('Stav se nepodařilo načíst')
    // 2026-12-29: "Začít" said that nothing was there yet, right under that line.
    expect(find('[data-card="map"]').textContent).toMatch(/Otevřít$/)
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

  it('does not touch the session while the editor in another tab is saving it', async () => {
    const path = `competitions/${NOW}/session.json`
    await putIndex([competition(NOW, 'Plzeň')], NOW)
    await opfs.putText(path, JSON.stringify({ competition_name: 'Plzeň', photos: 'older' }))
    const browser = new FakeBrowser()
    let release!: () => void
    const editorDone = new Promise<void>((r) => { release = r })
    void browser.open('editor').locks.request(`airq-session-${NOW}`, () => editorDone)
    const uninstallLocks = installLocks(browser.open('start page'))
    try {
      await openPage()
      await click(button('Přejmenovat'))
      await type('form input', 'Plzeň 2027')
      await click(button('Uložit název'))
      await until(() => expect(browser.queue.map((r) => r.name)).toEqual([`airq-session-${NOW}`]))
      await opfs.putText(path, JSON.stringify({ competition_name: 'Plzeň', photos: 'newer' }))
      release()
      await until(() => expect(find('h1').textContent).toBe('Plzeň 2027'))
      expect(JSON.parse((await opfs.text(path))!)).toMatchObject({ competition_name: 'Plzeň 2027', photos: 'newer' })
    } finally {
      uninstallLocks()
    }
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

  it('deletes the older competition that was confirmed, not the open one', async () => {
    await putIndex([competition(OLD, 'Loni'), competition(NOW, 'Letos')], NOW)
    await opfs.putText(`competitions/${OLD}/session.json`, '{"old":1}')
    await opfs.putText(`competitions/${NOW}/session.json`, '{"now":1}')
    await openPage()
    await until(() => expect(find(`[data-competition="${OLD}"] button`).hasAttribute('disabled')).toBe(false))
    await click(find(`[data-competition="${OLD}"] [aria-label^="Smazat"]`))
    await click(document.querySelector<HTMLElement>('[role="dialog"] .MuiButton-contained')!)
    await until(() => expect(container.querySelector(`[data-competition="${OLD}"]`)).toBeNull())
    expect(await stored()).toMatchObject({ activeCompetitionId: NOW, competitions: [{ id: NOW }] })
    expect(await opfs.text(`competitions/${NOW}/session.json`)).toBe('{"now":1}')
    expect(await opfs.text(`competitions/${OLD}/session.json`)).toBeNull()
  })

  // Review of 2026-12-28: Photo Placement does not touch the list, so weeks of work
  // there looked like an abandoned competition next to its Delete button.
  it('dates older competitions by the work on the map and opens the last used one after a delete', async () => {
    const dated = (id: string, name: string, day: string) => ({ ...competition(id, name), createdAt: day, lastModified: day })
    const MAP = 'comp-1785000000000-cccccc'
    await putIndex([dated(OLD, 'Předloni', '2026-11-20T12:00:00Z'), dated(MAP, 'Loni', '2026-11-10T12:00:00Z'), competition(NOW, 'Letos')], NOW)
    await opfs.putText(`competitions/${MAP}/corridors/session.json`, JSON.stringify({ updatedAt: '2026-12-20T12:00:00Z' }))
    await openPage()
    await until(() => expect(find(`[data-competition="${MAP}"]`).textContent).toContain('20. 12. 2026'))
    expect([...container.querySelectorAll('[data-competition]')].map((e) => e.getAttribute('data-competition'))).toEqual([MAP, OLD])

    await until(() => expect(find(`[data-competition="${OLD}"] button`).hasAttribute('disabled')).toBe(false))
    await click(button('Smazat'))
    await click(document.querySelector<HTMLElement>('[role="dialog"] .MuiButton-contained')!)
    await until(() => expect(find('h1').textContent).toBe('Loni'))
    // The real date is for the eye only; the list keeps what it had.
    expect((await stored()).competitions[1].lastModified).toBe('2026-11-10T12:00:00Z')
  })

  // 2026-12-29: found with a library that has one damaged entry.
  it('dates a competition by its creation when the last change is unreadable', async () => {
    const day = '2026-11-20T12:00:00Z'
    await putIndex([
      { ...competition(OLD, 'Předloni'), createdAt: day, lastModified: 'nonsense' },
      { ...competition('comp-1785000000000-cccccc', 'Loni'), lastModified: '2026-11-25T12:00:00Z' },
      competition(NOW, 'Letos'),
    ], NOW)
    await openPage()
    expect(find(`[data-competition="${OLD}"]`).textContent).toContain('Změněna 20. 11. 2026')
    expect(container.textContent).not.toContain('Invalid Date')
    expect([...container.querySelectorAll('[data-competition]')].at(-1)?.getAttribute('data-competition')).toBe(OLD)
  })

  it('does not claim 0 photos before a delete when they could not be counted (2026-12-29)', async () => {
    await putIndex([competition(OLD, 'Loni'), competition(NOW, 'Letos')], NOW)
    await opfs.putText(`competitions/${NOW}/photos/a`, 'JPEG')
    await opfs.putText(`competitions/${OLD}/photos`, 'a file where the folder should be')
    await openPage()
    await until(() => expect(find(`[data-competition="${OLD}"] button`).hasAttribute('disabled')).toBe(false))
    const question = async (el: HTMLElement) => {
      await click(el)
      const text = document.querySelector('[role="dialog"]')!.textContent
      await click(button('Zrušit'))
      await until(() => expect(document.querySelector('[role="dialog"]')).toBeNull())
      return text
    }
    expect(await question(find(`[data-competition="${OLD}"] [aria-label^="Smazat"]`))).toContain('Počet fotek se nepodařilo zjistit')
    expect(await question(button('Smazat'))).toContain('Fotek: 1')
  })

  it('shows that an older competition is being opened (2026-12-29)', async () => {
    await putIndex([competition(OLD, 'Loni'), competition(NOW, 'Letos')], NOW)
    vi.resetModules()
    const [{ default: App }, { I18nProvider }, { landingStorage }] = await Promise.all([
      import('../App'), import('../contexts/I18nContext'), import('../services/landingStorage'),
    ])
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>))
    await until(() => expect(find(`[data-competition="${OLD}"] button`).hasAttribute('disabled')).toBe(false))
    let store!: () => void
    const real = landingStorage.setActive.bind(landingStorage)
    vi.spyOn(landingStorage, 'setActive').mockImplementationOnce(async (id) => {
      await new Promise<void>((resolve) => { store = resolve })
      return real(id)
    })
    await click(find(`[data-competition="${OLD}"] button`))
    expect(find(`[data-competition="${OLD}"]`).textContent).toContain('Otevírám…')
    expect(find(`[data-competition="${OLD}"] button`).hasAttribute('disabled')).toBe(true)
    await act(async () => store())
    await until(() => expect(find('h1').textContent).toBe('Loni'))
  })

  // 2026-12-29: whoever works by keyboard was left nowhere after each of these.
  it('returns the focus to where the work was', async () => {
    await putIndex([competition(NOW, 'Letos')], NOW)
    await openPage()
    await click(button('Přejmenovat'))
    await click(button('Zrušit'))
    expect(document.activeElement?.textContent).toBe('Přejmenovat')
    await click(button('Přejmenovat'))
    await type('form input', 'Letos 2')
    await click(button('Uložit název'))
    await until(() => expect(document.activeElement?.textContent).toBe('Přejmenovat'))

    button('Přesné létání').focus() // as a real click or the keyboard does, unlike click() here
    await click(button('Přesné létání'))
    await until(() => expect(button('Rally').disabled).toBe(false))
    expect(document.activeElement?.textContent).toBe('Přesné létání')
    expect(document.activeElement?.getAttribute('aria-pressed')).toBe('true')

    await click(button('Začít novou soutěž'))
    await click(button('Zrušit'))
    expect(document.activeElement?.textContent).toBe('Začít novou soutěž')

    await click(button('Smazat'))
    await click(document.querySelector<HTMLElement>('[role="dialog"] .MuiButton-contained')!)
    await until(() => expect(document.querySelector('[role="dialog"]')).toBeNull())
    expect(document.activeElement).toBe(find('form input'))
  })

  // Second review of 2026-12-28: the page could show the deleted competition again,
  // or a spinner for ever, because the first load finished after the second.
  it('is not taken back by a slow first load when something changed meanwhile', async () => {
    await putIndex([competition(OLD, 'Loni'), competition(NOW, 'Letos')], NOW)
    vi.resetModules()
    const [{ default: App }, { I18nProvider }, { landingStorage }] = await Promise.all([
      import('../App'), import('../contexts/I18nContext'), import('../services/landingStorage'),
    ])
    let finishFirst!: () => void
    const held = new Promise<void>((r) => { finishFirst = r })
    const real = landingStorage.withRealDates.bind(landingStorage)
    let firstDone = false
    vi.spyOn(landingStorage, 'withRealDates').mockImplementationOnce(async (index) => {
      await held
      firstDone = true
      return real(index)
    })
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>))
    await until(() => expect(find('h1').textContent).toBe('Letos'))
    await click(button('Smazat'))
    await click(document.querySelector<HTMLElement>('[role="dialog"] .MuiButton-contained')!)
    await until(() => expect(find('h1').textContent).toBe('Loni'))
    finishFirst()
    await until(() => expect(firstDone).toBe(true))
    await act(async () => { await new Promise((r) => setTimeout(r, 50)) })
    expect(find('h1').textContent).toBe('Loni')
    expect(find('[data-step="home"]').getAttribute('aria-label')).toBe('Loni')
    expect(container.querySelector('main [role="status"]')).toBeNull()
  })

  it('keeps an editor in another tab from saving until the deleted competition is off the list', async () => {
    await putIndex([competition(OLD, 'Loni'), competition(NOW, 'Letos')], NOW)
    await opfs.putText(`competitions/${NOW}/session.json`, '{}')
    const browser = new FakeBrowser()
    const uninstallLocks = installLocks(browser.open('start page'))
    let listedAtEnd: string[] = []
    try {
      vi.resetModules()
      const { landingStorage } = await import('../services/landingStorage')
      // The editor wants to save while its files are being deleted.
      const folder = (opfs.children.get('competitions') as MemoryDirectory).children.get(NOW) as MemoryDirectory
      const remove = folder.removeEntry.bind(folder)
      let editorSave: Promise<unknown> | null = null
      folder.removeEntry = (...args: Parameters<typeof remove>) => {
        editorSave ??= browser.open('editor').locks.request(`airq-session-${NOW}`, async () => {
          listedAtEnd = (await stored()).competitions.map((c: { id: string }) => c.id)
        })
        return remove(...args)
      }
      await landingStorage.deleteCompetition(NOW)
      expect(editorSave).not.toBeNull()
      await editorSave
    } finally {
      uninstallLocks()
    }
    expect(listedAtEnd).toEqual([OLD])
  })

  it('says when another tab deleted the competition, and shows the current list', async () => {
    await putIndex([competition(OLD, 'Loni'), competition(NOW, 'Letos')], NOW)
    await openPage()
    await until(() => expect(find(`[data-competition="${OLD}"] button`).hasAttribute('disabled')).toBe(false))
    await putIndex([competition(NOW, 'Letos')], NOW)
    await click(find(`[data-competition="${OLD}"] button`))
    await until(() => expect(container.textContent).toContain('Tato soutěž už neexistuje'))
    await until(() => expect(container.querySelector(`[data-competition="${OLD}"]`)).toBeNull())
    expect(container.textContent).not.toContain('not found')
  })

  // The end-to-end test of the Back button loads a fresh page: Playwright turns
  // the browser's back/forward cache off.
  it('can be used again when the Back button restores it as it was left', async () => {
    await putIndex([competition(NOW, 'Letos')], NOW)
    await openPage()
    const cards = () => [...container.querySelectorAll<HTMLButtonElement>('[data-card]')]
    await click(cards()[0])
    await until(() => expect(cards().map((c) => c.disabled)).toEqual([true, true]))
    await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })) })
    await until(() => expect(cards().map((c) => c.disabled)).toEqual([false, false]))
    expect(container.querySelector('[data-card] [role="progressbar"]')).toBeNull()
  })

  // 2026-12-29: photos added on the map were missing in the question before a delete,
  // which still had the number from before the visit there.
  it('does not claim the old number of photos when the Back button restores it', async () => {
    await putIndex([competition(OLD, 'Loni'), competition(NOW, 'Letos')], NOW)
    vi.resetModules()
    const [{ default: App }, { I18nProvider }, { landingStorage }] = await Promise.all([
      import('../App'), import('../contexts/I18nContext'), import('../services/landingStorage'),
    ])
    await act(async () => root.render(<I18nProvider><App /></I18nProvider>))
    await until(() => expect(find(`[data-competition="${OLD}"] button`).hasAttribute('disabled')).toBe(false))
    await opfs.putText(`competitions/${NOW}/photos/a`, 'JPEG')
    let read!: () => void
    const real = landingStorage.withRealDates.bind(landingStorage)
    const look = vi.spyOn(landingStorage, 'withRealDates').mockImplementationOnce(async (index) => {
      await new Promise<void>((resolve) => { read = resolve })
      return real(index)
    })
    await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })) })
    await click(button('Smazat'))
    const question = () => document.querySelector('[role="dialog"]')!.textContent
    expect(question()).toContain('Zjišťuji počet fotek…')
    await until(() => expect(look).toHaveBeenCalled())
    expect(question()).toContain('Zjišťuji počet fotek…')
    expect(question()).not.toContain('Fotek:')
    await act(async () => read())
    await until(() => expect(question()).toContain('Fotek: 1'))
  })

  it('says that a new competition does not delete the current one', async () => {
    await putIndex([competition(NOW, 'Letos')], NOW)
    await openPage()
    await click(button('Začít novou soutěž'))
    await until(() => expect(find('form')?.textContent).toContain('„Letos“ zůstane uložená'))
    await click(button('Zrušit'))
    expect(find('h1').textContent).toBe('Letos')
  })

  it('offers a file to open on the first visit and next to a new competition', async () => {
    await openPage()
    expect(find('[data-action="open-file"]').textContent).toBe('Otevřít ze souboru')
    expect(find('main').textContent).toContain('Máte soutěž uloženou v souboru?')
    await act(async () => root.unmount())
    root = createRoot(container)
    await putIndex([competition(NOW, 'Plzeň')], NOW)
    await openPage()
    expect(find('[data-action="open-file"]').textContent).toBe('Otevřít ze souboru')
  })

  it('removes a half-opened competition before it can get into the list', async () => {
    // The list is lost, so it is made anew from the folders: the worst moment for a rest.
    await opfs.putText('opening-projects.json', JSON.stringify({ ids: [OLD] }))
    await opfs.putText(`competitions/${OLD}/corridors/session.json`, JSON.stringify({ markers: [{ id: 'a' }] }))
    await opfs.putText(`competitions/${NOW}/session.json`, JSON.stringify({ competition_name: 'Plzeň' }))
    await openPage()
    expect(find('h1').textContent).toBe('Plzeň')
    expect((await stored()).competitions.map((c: { id: string }) => c.id)).toEqual([NOW])
    expect(await opfs.text(`competitions/${OLD}/corridors/session.json`)).toBeNull()
    expect(JSON.parse((await opfs.text('opening-projects.json'))!).ids).toEqual([])
  })

  it('asks about saving before a new competition, but not when there is nothing to save', async () => {
    await putIndex([competition(NOW, 'Plzeň')], NOW)
    await opfs.putText(`competitions/${NOW}/corridors/session.json`, JSON.stringify({ markers: [{ id: 'a', lng: 14, lat: 50 }] }))
    await openPage()
    await click(button('Začít novou soutěž'))
    expect(document.querySelector('[data-project-dialog="start-new"]')!.textContent).toContain('„Plzeň“')
    expect(container.querySelector('form')).toBeNull()
    await click(button('Pokračovat bez uložení'))
    await until(() => expect(container.querySelector('form')).not.toBeNull())
    expect((await stored()).competitions).toHaveLength(1)
  })

  // Review of 2026-12-29: what the page had read when it was loaded counted for ever.
  it('asks about one that was empty and was worked in in another tab', async () => {
    await putIndex([competition(NOW, 'Plzeň')], NOW)
    await openPage()
    await opfs.putText(`competitions/${NOW}/corridors/session.json`, JSON.stringify({ markers: [{ id: 'a', lng: 14, lat: 50 }] }))
    await click(button('Začít novou soutěž'))
    await until(() => expect(document.querySelector('[data-project-dialog="start-new"]')).not.toBeNull())
  })

  it('goes straight to the form when the open competition is empty', async () => {
    await putIndex([competition(NOW, 'Plzeň')], NOW)
    await openPage()
    await click(button('Začít novou soutěž'))
    await until(() => expect(container.querySelector('form')).not.toBeNull())
    expect(document.querySelector('[data-project-dialog]')).toBeNull()
  })
})

/**
 * 2026-12-30: the message after opening a file kept the name of the previous competition
 * from the moment of opening, and went on saying where to find one that was not there.
 */
describe('the message after a competition was opened from a file (2026-12-30)', { timeout: 60_000 }, () => {
  const SAMPLE = path.resolve(import.meta.dirname, '../../../shared-project-file/__tests__/fixtures/format-1.zip')
  const NAME = 'Rallye „Žďár“ 1/2 "finále"'
  const OPENED = `Soutěž „${NAME}“ je otevřená ze souboru.`
  const KEPT = 'Předchozí soutěž „Letos“ najdete mezi staršími soutěžemi.'
  const message = () => container.querySelector('.MuiAlert-colorSuccess')?.textContent ?? null
  /** Choose the sample as a user does, and wait until it is the open one. */
  const openSample = async () => {
    const input = container.querySelector<HTMLInputElement>('input[type="file"]')!
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([fs.readFileSync(SAMPLE)], 'zavod.zip')] })
    await act(async () => { input.dispatchEvent(new Event('change', { bubbles: true })) })
    await until(() => expect(document.querySelector('[data-project-dialog]')).toBeNull())
    expect(find('h1').textContent).toBe(NAME)
  }
  const rowReady = (id: string) => until(() => expect(find(`[data-competition="${id}"] button`).hasAttribute('disabled')).toBe(false))
  beforeEach(async () => {
    await putIndex([competition(OLD, 'Loni'), competition(NOW, 'Letos')], NOW)
    // The stand-in has no room for photos.
    navigator.storage.estimate = async () => ({ usage: 0, quota: 1e9 })
    for (const id of [OLD, NOW]) await opfs.putText(`competitions/${id}/session.json`, '{}')
    await openPage()
  })

  it('says where the previous one is, by its name of now', async () => {
    await openSample()
    expect(message()).toContain(`${OPENED} ${KEPT}`)
    // Another tab renames it, and this page reads the list again.
    const index = await stored()
    index.competitions.find((c: { id: string }) => c.id === NOW).name = 'Letos 2'
    await opfs.putText('competitions-index.json', JSON.stringify(index))
    await act(async () => { window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })) })
    await until(() => expect(message()).toContain('Předchozí soutěž „Letos 2“ najdete'))
  })

  it('does not point to the previous one after it was deleted', async () => {
    await openSample()
    await rowReady(NOW)
    await click(find(`[data-competition="${NOW}"] [data-action="delete"]`))
    await click(document.querySelector<HTMLElement>('[role="dialog"] .MuiButton-contained')!)
    await until(() => expect(container.querySelector(`[data-competition="${NOW}"]`)).toBeNull())
    expect(message()).toContain(OPENED)
    expect(message()).not.toContain('Předchozí')
  })

  it('goes away when the previous one is opened again', async () => {
    await openSample()
    await rowReady(NOW)
    await click(find(`[data-competition="${NOW}"] button`))
    await until(() => expect(find('h1').textContent).toBe('Letos'))
    expect(message()).toBeNull()
  })

  it('does not point to a previous one that another tab had deleted before', async () => {
    await putIndex([competition(OLD, 'Loni')], OLD)
    await openSample()
    expect(message()).toContain(OPENED)
    expect(message()).not.toContain('Předchozí')
  })
})

/**
 * 2026-12-30: a confirmed deletion cut off a tab that was writing the competition into a
 * file for more than 20 s. The file was not finished and the competition was gone.
 */
describe('deleting a competition that another tab is saving to a file (2026-12-30)', { timeout: 60_000 }, () => {
  let browser: FakeBrowser
  let editor: ReturnType<typeof createCompetitionTab>
  let endFile: (isWhole: boolean) => void
  let undo: () => void

  /** The page with one competition, an editor writing it into a file, and the deletion confirmed. */
  beforeEach(async () => {
    await putIndex([competition(OLD, 'Loni'), competition(NOW, 'Letos')], NOW)
    for (const id of [OLD, NOW]) await opfs.putText(`competitions/${id}/session.json`, '{}')
    browser = new FakeBrowser()
    undo = installLocks(browser.open('start page'))
    editor = createCompetitionTab(browser.open('editor').environment, vi.fn(), vi.fn())
    await editor.start('editor', NOW)
    editor.waitForFile(new Promise((done) => { endFile = done }))
    await openPage()
    await click(button('Smazat'))
    vi.useFakeTimers()
    await click(document.querySelector<HTMLElement>('[role="dialog"] .MuiButton-contained')!)
  })
  afterEach(() => {
    vi.useRealTimers()
    undo()
  })
  const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms) })
  const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')
  const says = () => dialog()!.querySelector('[role="status"]')?.textContent
  const isStored = async () => (await stored()).competitions.some((c: { id: string }) => c.id === NOW)
    && (await opfs.text(`competitions/${NOW}/session.json`)) !== null

  it('waits in sight from the click on, however long it takes, then deletes', async () => {
    // Right after the click.
    expect(button('Mažu…').disabled).toBe(true)
    expect(button('Mažu…').querySelector('[role="progressbar"]')).not.toBeNull()
    await pass(3_000)
    expect(says()).toBe('Čekám, až se na jiné kartě dokončí ukládání.')
    expect(button('Čekám…').disabled).toBe(true)
    expect(button('Zrušit').disabled).toBe(false)
    expect(document.activeElement).toBe(button('Zrušit'))

    await pass(120_000)
    expect(says()).toContain('zatím se nesmazalo nic')
    expect(dialog()!.querySelector('[role="status"] [role="progressbar"]')).not.toBeNull()
    for (const b of dialog()!.querySelectorAll('button')) expect(b.querySelector('svg')).not.toBeNull()
    expect(document.activeElement).toBe(button('Zrušit'))
    expect(await isStored()).toBe(true)
    expect(editor.getState().phase).toBe('handing-over')

    endFile(true)
    await pass(1_000)
    expect(editor.getState()).toEqual({ phase: 'moved', reason: 'delete', saved: true })
    expect(await isStored()).toBe(false)
    expect(dialog()).toBeNull()
  })

  it.each([['at once', 3_000], ['after a long time', 60_000]])('a cancel %s keeps everything and is no error', async (_when, ms) => {
    await pass(ms)
    await click(button('Zrušit'))
    await pass(3_000)
    expect(dialog()).toBeNull()
    expect(await isStored()).toBe(true)
    expect(container.querySelector('[role="alert"]')).toBeNull()
    expect(editor.getState()).toEqual({ phase: 'open' })
  })

  // Second review: the map was closed at once and said that the competition was deleted.
  it('a cancel gives the other tool back too, with work it could not save', async () => {
    const map = createCompetitionTab(browser.open('map').environment, vi.fn(), vi.fn())
    void map.start('map', NOW)
    map.onHandOver(async () => false)
    await pass(30_000)
    expect(map.getState()).toEqual({ phase: 'handing-over', deleting: true })
    await click(button('Zrušit'))
    await pass(3_000)
    expect(await isStored()).toBe(true)
    expect(map.getState()).toEqual({ phase: 'open' })
  })

  it('deletes without waiting only when the user says so', async () => {
    await pass(60_000)
    await click(button('Smazat bez čekání'))
    await pass(3_000)
    expect(dialog()).toBeNull()
    expect(await isStored()).toBe(false)
    expect(editor.getState()).toEqual({ phase: 'moved', reason: 'delete', saved: false, fileLost: true })
  })
})
