/**
 * The start page in the Windows app (2026-12-28). Until then Windows had a page of its
 * own, `desktop/renderer`, with its own copy of every rule; its tests
 * (`launcher.test.js`, `launcherCleanup.test.js`) moved here.
 *
 * The real page talks through the real `preload.js` to the real `main.js` over real
 * files. Only Electron itself is replaced.
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompetitionsIndex } from '@airq/competitions'
import { startMainProcess } from '../../../desktop/__tests__/support/mainProcess.js'
import type { StartPageBridge } from '../types/electronApi'
import cs from '../locales/cs.json'
import en from '../locales/en.json'

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 }) // slow, not red, on a busy machine

let tmp: string
let main: Awaited<ReturnType<typeof startMainProcess>>
let bridge: StartPageBridge
let container: HTMLElement
let root: Root | null

const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()
const sessions = () => path.join(tmp, 'user', 'photo-sessions')
const indexFile = () => path.join(sessions(), 'competitions-index.json')
const configFile = () => path.join(tmp, 'user', 'config.json')
const readJson = <T,>(file: string): T => JSON.parse(fs.readFileSync(file, 'utf8')) as T
const index = () => readJson<CompetitionsIndex>(indexFile())
const ids = () => index().competitions.map((c) => c.id)

interface Seed { name?: string; changed?: number; photos?: number; lastModified?: string }
/** Put a competition on disk; ages in days. Returns its entry in the list. */
function seed(id: string, { name = `Name ${id}`, changed = 1, photos = 0, lastModified = daysAgo(changed) }: Seed = {}) {
  const dir = path.join(sessions(), 'competitions', id)
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true })
  for (let i = 0; i < photos; i++) fs.writeFileSync(path.join(dir, 'photos', `p${i}.jpg`), 'JPEG')
  fs.writeFileSync(path.join(dir, 'session.json'), JSON.stringify({ competition_name: name, updatedAt: daysAgo(changed) }))
  return { id, name, discipline: 'rally', createdAt: daysAgo(90), lastModified, photoCount: 0, isActive: false }
}
const putIndex = (competitions: object[], activeCompetitionId: string | null) =>
  fs.writeFileSync(indexFile(), JSON.stringify({ competitions, activeCompetitionId, version: 1 }))

const until = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check() }, { timeout: 15_000 })
const find = (selector: string) => document.querySelector<HTMLElement>(selector)
const button = (text: string | RegExp) =>
  [...document.querySelectorAll('button')].find((b) => (typeof text === 'string' ? b.textContent?.trim() === text : text.test(b.textContent ?? '')))
const click = (el: HTMLElement | null | undefined) => {
  if (!el) throw new Error(`Nothing to click in: ${document.body.textContent}`)
  return act(async () => el.click())
}
const type = (selector: string, value: string) => act(async () => {
  const input = document.querySelector<HTMLInputElement>(selector)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})
const row = (id: string) => find(`[data-competition="${id}"]`)
const rows = () => [...document.querySelectorAll('[data-competition]')].map((r) => r.getAttribute('data-competition'))
const dialog = () => find('[role="dialog"]')
const lastPage = () => main.windows[0].loaded.at(-1)

const closePage = async () => {
  await act(async () => root?.unmount())
  root = null
}
/** Start the page as the window does; the main process keeps running between two starts. */
async function openPage(untilLoaded = true) {
  await closePage()
  window.electronAPI = bridge
  vi.resetModules()
  const [{ default: App }, { I18nProvider }] = await Promise.all([import('../App'), import('../contexts/I18nContext')])
  root = createRoot(container)
  await act(async () => root!.render(<I18nProvider><App /></I18nProvider>))
  if (!untilLoaded) return
  await until(() => {
    expect(find('main')).not.toBeNull()
    expect(find('main > div > [role="status"]')).toBeNull()
    // The buttons wait for the whole load, which ends after the competition is shown.
    expect(find('[data-competition] button[disabled]')).toBeNull()
  })
}

beforeAll(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  await import('../App')
})
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  for (const level of ['error', 'warn', 'log'] as const) vi.spyOn(console, level).mockImplementation(() => {})
  localStorage.clear()
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-start-'))
  fs.mkdirSync(sessions(), { recursive: true })
  fs.mkdirSync(path.join(tmp, 'resources')) // without the bundled sample
  main = await startMainProcess({ userData: path.join(tmp, 'user'), resourcesPath: path.join(tmp, 'resources') })
  bridge = main.bridge() as StartPageBridge
  container = document.body.appendChild(document.createElement('div'))
})
afterEach(async () => {
  await closePage()
  container.remove()
  delete window.electronAPI
  await main.invoke('storage-init')
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  fs.rmSync(tmp, { recursive: true, force: true })
})

describe('first start', () => {
  it('asks for the competition, says nothing about a browser and measures nothing', async () => {
    await openPage()
    expect(find('form')).not.toBeNull()
    expect(document.body.textContent).toContain('Fotky zůstávají v tomto počítači.')
    expect(document.body.textContent).not.toMatch(/prohlížeč|Měříme|competition\.|folder\.|\{\{/)
    expect(find('[data-library]')).toBeNull()
    // The page explains itself: no tour starts and nothing offers one.
    expect(find('.driver-popover')).toBeNull()
  })

  it('goes on without a folder on one click', async () => {
    await openPage()
    await type('form input', ' Jarní rally ')
    await click(button('Začít umístěním fotek'))
    await until(() => expect(lastPage()).toContain('app://map-corridors/'))
    const [created] = index().competitions
    expect(created).toMatchObject({ name: 'Jarní rally', discipline: 'rally' })
    expect(created).not.toHaveProperty('workingDir')
    expect(lastPage()).toBe(`app://map-corridors/index.html?competitionId=${created.id}&discipline=rally`)
    // The menu shortcuts open the same competition.
    expect(readJson<{ activeCompetitionId: string }>(configFile()).activeCompetitionId).toBe(created.id)
  })
})

it('does not offer to create the competition again when only the map did not open', async () => {
  bridge = { ...bridge, navigateToApp: async () => { throw new Error('gone') } }
  await openPage()
  await type('form input', 'Jarní rally')
  await click(button('Začít umístěním fotek'))
  await until(() => expect(find('h1')?.textContent).toBe('Jarní rally'))
  expect(find('form')).toBeNull()
  expect(document.body.textContent).toContain('Aplikaci se nepodařilo otevřít.')
  expect(ids()).toHaveLength(1)
})

describe('folder of a new competition', () => {
  const field = () => find('[data-field="folder"]')!
  const folder = (name: string) => {
    const dir = path.join(tmp, name)
    fs.mkdirSync(dir)
    return dir
  }

  it('stores the chosen folder and discipline', async () => {
    const chosen = folder('Plzeň 2027')
    const titles: (string | undefined)[] = []
    let answer = () => {}
    main.user.pickFolder = ({ title }) => {
      titles.push(title)
      return new Promise((resolve) => { answer = () => resolve({ canceled: false, filePaths: [chosen] }) })
    }
    await openPage()
    await type('form input', 'Plzeň')
    await click(button('Vybrat složku'))
    // The native window can hide behind others, so the page says what it waits for.
    expect(field().textContent).toContain('Čekám na výběr složky…')
    await act(async () => answer())
    await until(() => expect(find('[data-folder-path]')?.textContent).toBe(chosen))
    expect(titles).toEqual(['Vyberte složku pro soutěž „Plzeň“'])

    await click(button('Precision'))
    await click(button('Začít umístěním fotek'))
    await until(() => expect(lastPage()).toMatch(/^app:\/\/map-corridors\/.*discipline=precision$/))
    expect(index().competitions).toMatchObject([{ name: 'Plzeň', discipline: 'precision', workingDir: chosen }])
  })

  it('says that a network folder cannot be used and keeps the one chosen before', async () => {
    const chosen = folder('ok')
    const answers = [
      { canceled: false, filePaths: [chosen] },
      { canceled: false, filePaths: ['\\\\server\\share'] },
      { canceled: true, filePaths: [] },
    ]
    main.user.pickFolder = async () => answers.shift()!
    await openPage()
    await click(button('Vybrat složku'))
    await until(() => expect(find('[data-folder-path]')?.textContent).toBe(chosen))
    await click(button('Změnit složku'))
    await until(() => expect(field().querySelector('[role="alert"]')?.textContent).toContain('Síťové cesty (\\\\server\\složka)'))
    expect(find('[data-folder-path]')?.textContent).toBe(chosen)

    // Cancelling is a decision, not an error.
    await click(button('Změnit složku'))
    await until(() => expect(button('Změnit složku')!.disabled).toBe(false))
    expect(field().querySelector('[role="alert"]')).toBeNull()
    expect(find('[data-folder-path]')?.textContent).toBe(chosen)

    await click(find('[aria-label="Nepoužít složku"]'))
    expect(find('[data-folder-path]')).toBeNull()
  })

  it('says when the folder window could not be opened', async () => {
    main.user.pickFolder = async () => { throw new Error('no display') }
    await openPage()
    await click(button('Vybrat složku'))
    await until(() => expect(field().querySelector('[role="alert"]')?.textContent).toContain('se nepodařilo otevřít'))
    expect(document.body.textContent).not.toContain('no display')
  })

  it('stays on the page to say that the chosen folder was not stored', async () => {
    const chosen = folder('usb')
    main.user.pickFolder = async () => ({ canceled: false, filePaths: [chosen] })
    await openPage()
    await type('form input', 'Plzeň')
    await click(button('Vybrat složku'))
    await until(() => expect(find('[data-folder-path]')).not.toBeNull())
    const before = main.windows[0].loaded.length
    fs.rmdirSync(chosen) // the disk was unplugged
    await click(button('Začít umístěním fotek'))
    await until(() => expect(find('h1')?.textContent).toBe('Plzeň'))
    expect(document.body.textContent).toContain('vybranou složku se k ní nepodařilo uložit')
    expect(main.windows[0].loaded).toHaveLength(before)
    expect(ids()).toHaveLength(1)
  })
})

describe('library', () => {
  it('is in sight with date and photos, last changed first', async () => {
    putIndex([seed('old', { changed: 9, photos: 3 }), seed('open'), seed('newer', { changed: 2 })], 'open')
    await openPage()
    expect(find('[data-library] h2')?.textContent).toBe('Další soutěže (2)')
    expect(rows()).toEqual(['newer', 'old'])
    expect(row('old')!.textContent).toContain(`Změněna ${new Date(daysAgo(9)).toLocaleDateString('cs-CZ')} · Fotek: 3`)
    expect(find('[data-library] input')).toBeNull()
  })

  it('sorts by the last change of the route, which the list does not know', async () => {
    putIndex([seed('open'), seed('mapped', { changed: 9 }), seed('edited', { changed: 5 })], 'open')
    const corridors = path.join(sessions(), 'competitions', 'mapped', 'corridors')
    fs.mkdirSync(corridors)
    fs.writeFileSync(path.join(corridors, 'session.json'), JSON.stringify({ updatedAt: daysAgo(2) }))
    await openPage()
    expect(rows()).toEqual(['mapped', 'edited'])
    expect(row('mapped')!.textContent).toContain(new Date(daysAgo(2)).toLocaleDateString('cs-CZ'))
  })

  it('opens a competition here and tells the menu', async () => {
    putIndex([seed('other'), seed('open')], 'open')
    await openPage()
    await click(row('other')!.querySelector<HTMLElement>('button'))
    await until(() => expect(find('h1')?.textContent).toBe('Name other'))
    expect(rows()).toEqual(['open'])
    expect(index().activeCompetitionId).toBe('other')
    expect(readJson<{ activeCompetitionId: string }>(configFile()).activeCompetitionId).toBe('other')
  })

  it('deletes only what was confirmed, with its files', async () => {
    putIndex([seed('other', { photos: 1 }), seed('open')], 'open')
    await openPage()
    await click(row('other')!.querySelector<HTMLElement>('[aria-label^="Smazat"]'))
    expect(dialog()!.textContent).toContain('Name other')
    expect(ids()).toEqual(['other', 'open'])
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Smazat'))
    await until(() => expect(row('other')).toBeNull())
    expect(ids()).toEqual(['open'])
    expect(fs.existsSync(path.join(sessions(), 'competitions', 'other'))).toBe(false)
  })

  // The old start page named every new competition "Soutěž" (review of 2026-12-28).
  it('says which of two competitions with the same name is to be deleted', async () => {
    putIndex([seed('full', { name: 'Soutěž', changed: 4, photos: 3 }), seed('empty', { name: 'Soutěž', changed: 9 }), seed('open')], 'open')
    await openPage()
    const asked = async (id: string) => {
      await click(row(id)!.querySelector<HTMLElement>('[aria-label^="Smazat"]'))
      const text = dialog()!.textContent
      await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Zrušit'))
      await until(() => expect(dialog()).toBeNull())
      return text
    }
    expect(await asked('full')).toContain(`Změněna ${new Date(daysAgo(4)).toLocaleDateString('cs-CZ')} · Fotek: 3`)
    expect(await asked('empty')).toContain(`Změněna ${new Date(daysAgo(9)).toLocaleDateString('cs-CZ')} · Fotek: 0`)
  })

  it('says that a competition was deleted in another window, not in a tab', async () => {
    const [open, gone] = [seed('open'), seed('gone')]
    putIndex([open, gone], 'open')
    await openPage()
    putIndex([open], 'open')
    await click(row('gone')!.querySelector<HTMLElement>('button'))
    await until(() => expect(find('main [role="alert"]')?.textContent).toContain('v jiném okně aplikace'))
    await until(() => expect(row('gone')).toBeNull())
  })

  it('shows the open competition before the last changes of all are read', async () => {
    putIndex([seed('open', { photos: 2 }), seed('old', { changed: 9 })], 'open')
    let read = () => {}
    const { library } = bridge.competitions
    bridge = { ...bridge, competitions: { ...bridge.competitions, library: async () => {
      await new Promise<void>((resolve) => { read = resolve })
      return library()
    } } }
    await openPage(false)
    await until(() => expect(find('h1')?.textContent).toBe('Name open'))
    // The list says 0 photos, which nobody has checked yet.
    await click(button('Smazat'))
    expect(dialog()!.textContent).toContain('Změněna')
    expect(dialog()!.textContent).not.toContain('Fotek')
    // Counting can take a while in a big library, and no button of the list works yet.
    expect(row('old')!.textContent).toContain('Zjišťuji počet fotek…')
    expect(dialog()!.textContent).toContain('Zjišťuji počet fotek…')
    expect(row('old')!.querySelector('button')!.disabled).toBe(true)
    await act(async () => read())
    await until(() => expect(row('old')!.querySelector('button')!.disabled).toBe(false))
    expect(dialog()!.textContent).toContain('Fotek: 2')
  })

  it('stays usable when the last changes cannot be read', async () => {
    putIndex([seed('open'), seed('old', { changed: 9 })], 'open')
    bridge = { ...bridge, competitions: { ...bridge.competitions, library: async () => { throw new Error('EIO') } } }
    await openPage()
    expect(rows()).toEqual(['old'])
    expect(find('main [role="alert"]')).toBeNull()
  })

  // 2026-12-29: a row said "Photos: 0" for photos nobody had been able to count.
  describe('number of photos that could not be read', () => {
    const UNREAD = 'Počet fotek se nepodařilo zjistit'
    const askToDelete = async (id: string) => {
      await click(row(id)!.querySelector<HTMLElement>('[aria-label^="Smazat"]'))
      return dialog()!.textContent
    }

    it('is a plain number, 0 included, once the folders were read', async () => {
      putIndex([seed('open'), seed('empty'), seed('full', { photos: 2 })], 'open')
      await openPage()
      expect(row('empty')!.textContent).toContain('Fotek: 0')
      expect(row('full')!.textContent).toContain('Fotek: 2')
      expect(document.body.textContent).not.toContain(UNREAD)
      expect(await askToDelete('empty')).toContain('Fotek: 0')
    })

    it('is said to be unknown in every row when no folder could be read', async () => {
      putIndex([seed('open'), seed('a', { photos: 2 }), seed('b')], 'open')
      bridge = { ...bridge, competitions: { ...bridge.competitions, library: async () => { throw new Error('EIO') } } }
      await openPage()
      for (const id of ['a', 'b']) {
        expect(row(id)!.textContent).toContain(UNREAD)
        expect(row(id)!.textContent).toContain('Změněna')
        expect(row(id)!.textContent).not.toMatch(/Fotek:|Zjišťuji/)
      }
      const question = await askToDelete('a')
      expect(question).toContain(UNREAD)
      expect(question).not.toContain('Fotek:')
    })

    it('is said to be unknown only for the competition it is unknown of, in the clean-up too', async () => {
      putIndex([seed('open'), seed('broken', { changed: 50 }), seed('fine', { changed: 45, photos: 3 })], 'open')
      const photos = path.join(sessions(), 'competitions', 'broken', 'photos')
      fs.rmdirSync(photos)
      fs.writeFileSync(photos, 'not a folder')
      await openPage()
      expect(row('broken')!.textContent).toContain(UNREAD)
      expect(row('fine')!.textContent).toContain('Fotek: 3')
      await click(button('Vyčistit'))
      const [broken, fine] = [...dialog()!.querySelectorAll('li')].map((li) => li.textContent)
      expect(broken).toMatch(new RegExp(`Name broken.*Poslední změna: .* · ${UNREAD}$`))
      expect(fine).toMatch(/Name fine.*Fotek: 3$/)
    })
  })

  // 2026-12-29: after every delete the rows lost their numbers and jumped to the order
  // of the list, which does not know the work on the map, and then back again.
  it('keeps numbers and order while the folders are read again', async () => {
    putIndex([seed('open'), seed('gone'), seed('mapped', { changed: 9, photos: 2 }), seed('edited', { changed: 5 })], 'open')
    const corridors = path.join(sessions(), 'competitions', 'mapped', 'corridors')
    fs.mkdirSync(corridors)
    fs.writeFileSync(path.join(corridors, 'session.json'), JSON.stringify({ updatedAt: daysAgo(2) }))
    let read: (() => void) | null = null
    let hold = false
    const { library } = bridge.competitions
    bridge = { ...bridge, competitions: { ...bridge.competitions, library: async () => {
      if (hold) await new Promise<void>((resolve) => { read = resolve })
      return library()
    } } }
    await openPage()
    expect(rows()).toEqual(['gone', 'mapped', 'edited'])
    hold = true
    await click(row('gone')!.querySelector<HTMLElement>('[aria-label^="Smazat"]'))
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Smazat'))
    await until(() => expect(row('gone')).toBeNull())
    await until(() => expect(read).not.toBeNull())
    expect(rows()).toEqual(['mapped', 'edited'])
    expect(row('mapped')!.textContent).toContain('Fotek: 2')
    await act(async () => read!())
    await until(() => expect(dialog()).toBeNull())
    expect(rows()).toEqual(['mapped', 'edited'])
  })

  // 2026-12-29: whoever works by keyboard was left nowhere after each of these.
  it('gives the focus to the next row after a delete, and to the name after opening', async () => {
    putIndex([seed('open'), seed('a', { changed: 2 }), seed('b', { changed: 3 }), seed('c', { changed: 4 })], 'open')
    await openPage()
    const remove = async (id: string) => {
      const opener = row(id)!.querySelector<HTMLElement>('[aria-label^="Smazat"]')!
      opener.focus()
      await click(opener)
      await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Smazat'))
      await until(() => expect(dialog()).toBeNull())
    }
    await remove('b')
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Smazat soutěž Name c')
    await remove('c') // the last one: up instead of down
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Smazat soutěž Name a')
    const opener = row('a')!.querySelector<HTMLElement>('button')!
    opener.focus()
    await click(opener)
    await until(() => expect(document.activeElement).toBe(find('h1')))
    expect(find('h1')?.textContent).toBe('Name a')
  })

  // 2026-12-29: reading every folder can take a while, and whoever went on to the search
  // field meanwhile had the focus taken away in the middle of a word.
  it('leaves the focus where the user has put it while the folders are being read', async () => {
    putIndex([seed('open'), ...Array.from({ length: 10 }, (_, i) => seed(`c${i}`, { changed: i + 2 }))], 'open')
    let read: (() => void) | null = null
    let hold = false
    const { library } = bridge.competitions
    bridge = { ...bridge, competitions: { ...bridge.competitions, library: async () => {
      if (hold) await new Promise<void>((resolve) => { read = resolve })
      return library()
    } } }
    await openPage()
    hold = true
    const search = () => find('[data-library] input')
    /** Goes on to the search field while the folders are read after a change; returns the text of what has the focus then. */
    const focusAfterReading = async () => {
      await until(() => expect(read).not.toBeNull())
      search()!.focus()
      await act(async () => read!())
      read = null
      // The list can be used again: the change is over, with all that follows it.
      await until(() => expect(find('[data-competition] button[disabled]')).toBeNull())
      await act(async () => { await new Promise((r) => setTimeout(r, 20)) })
      return document.activeElement === search() ? 'search' : document.activeElement?.textContent
    }

    await click(button('Precision'))
    const afterDiscipline = await focusAfterReading()

    await click(button('Přejmenovat'))
    await type('main form input', 'Name open 2')
    await click(button('Uložit název'))
    const afterRename = await focusAfterReading()
    expect(find('h1')?.textContent).toBe('Name open 2')

    await click(row('c3')!.querySelector('button'))
    await until(() => expect(find('h1')?.textContent).toBe('Name c3'))
    const afterOpening = await focusAfterReading()

    expect({ afterDiscipline, afterRename, afterOpening })
      .toEqual({ afterDiscipline: 'search', afterRename: 'search', afterOpening: 'search' })
  })

  it('counts one deleted by a second copy of the app as deleted, but not one that is still there', async () => {
    const [open, gone, stuck] = [seed('open'), seed('gone'), seed('stuck')]
    putIndex([open, gone, stuck], 'open')
    bridge = { ...bridge, competitions: { ...bridge.competitions, delete: (id) => (
      id === 'stuck' ? Promise.reject(new Error('EBUSY')) : main.invoke('competition-delete', id)) } }
    await openPage()
    const remove = async (id: string) => {
      await click(row(id)!.querySelector<HTMLElement>('[aria-label^="Smazat"]'))
      await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Smazat'))
      await until(() => expect(dialog()).toBeNull())
    }
    putIndex([open, stuck], 'open')
    await remove('gone')
    await until(() => expect(row('gone')).toBeNull())
    expect(find('main [role="alert"]')).toBeNull()

    await remove('stuck')
    expect(find('main [role="alert"]')?.textContent).toContain('Soutěž se nepodařilo smazat.')
    expect(row('stuck')).not.toBeNull()
  })

  it('can be searched without accents once it is long', async () => {
    const many = Array.from({ length: 9 }, (_, i) => seed(`c${i}`, { name: i === 4 ? 'Plzeň jaro' : `Soutěž ${i}` }))
    putIndex([seed('open'), ...many], 'open')
    await openPage()
    expect(rows()).toHaveLength(9)
    await type('[data-library] input', 'PLZEN')
    expect(rows()).toEqual(['c4'])
    await type('[data-library] input', 'nic')
    expect(rows()).toEqual([])
    expect(find('[data-library] [role="status"]')?.textContent).toBe('Hledání neodpovídá žádná soutěž.')
    await click(find('[aria-label="Vymazat hledání"]'))
    expect(rows()).toHaveLength(9)
  })

  it('opens the one changed last when none is open', async () => {
    putIndex([seed('old', { changed: 9 }), seed('newer', { changed: 2 })], null)
    await openPage()
    expect(find('h1')?.textContent).toBe('Name newer')
    expect(index().activeCompetitionId).toBe('newer')
  })

  it('opens the one whose route was changed last, which the list does not know', async () => {
    putIndex([seed('mapped', { changed: 9 }), seed('edited', { changed: 5 })], null)
    const corridors = path.join(sessions(), 'competitions', 'mapped', 'corridors')
    fs.mkdirSync(corridors)
    fs.writeFileSync(path.join(corridors, 'session.json'), JSON.stringify({ updatedAt: daysAgo(2) }))
    await openPage()
    expect(find('h1')?.textContent).toBe('Name mapped')
  })

  it('shows the list even when that could not be stored', async () => {
    putIndex([seed('old', { changed: 9 }), seed('newer', { changed: 2 })], null)
    bridge = { ...bridge, competitions: { ...bridge.competitions, setActive: async () => { throw new Error('EBUSY') } } }
    await openPage()
    expect(find('h1')?.textContent).toBe('Name newer')
    expect(rows()).toEqual(['old'])
  })

  it('leaves for an app with the open competition, and says when that failed', async () => {
    putIndex([seed('open')], 'open')
    await openPage()
    const { navigateToApp } = bridge
    bridge = { ...bridge, navigateToApp: async () => { throw new Error('gone') } }
    await openPage()
    await click(find('[data-card="editor"]'))
    await until(() => expect(document.body.textContent).toContain('Aplikaci se nepodařilo otevřít.'))
    expect(find('[data-card="editor"]')!.hasAttribute('disabled')).toBe(false)

    bridge = { ...bridge, navigateToApp }
    await openPage()
    await click(find('[data-step="editor"]'))
    await until(() => expect(lastPage()).toBe('app://photo-helper/index.html?competitionId=open&discipline=rally'))
  })
})

describe('language', () => {
  it('comes from the settings and goes there, menu included', async () => {
    await bridge.setConfig('locale', 'cs') // written by versions before the shared bar
    await openPage()
    expect(document.documentElement.lang).toBe('cs')
    expect(button('Začít umístěním fotek')).toBeDefined()

    const czechMenu = main.menuLabels()
    await click(find('[data-testid="language"]'))
    await until(() => expect(document.documentElement.lang).toBe('en'))
    await until(() => expect(readJson<{ locale: string }>(configFile()).locale).toBe('en'))
    expect(main.menuLabels()).not.toEqual(czechMenu)
    expect(localStorage.getItem('app-locale')).toBeNull()

    await openPage()
    expect(document.body.textContent).toContain('The photos stay on this computer.')
    expect(document.body.textContent).not.toMatch(/browser/i)
  })
})

describe('list that could not be read (STO-03, SEC-01, 2026-12-23)', () => {
  it('says so, offers nothing to create, and recovers on retry', async () => {
    seed('open')
    fs.mkdirSync(indexFile()) // reading it fails, as when another program holds the file
    await openPage()
    expect(document.body.textContent).toContain(cs.desktop.competition.loadFailed)
    expect(find('form')).toBeNull()
    expect(button('Začít novou soutěž')).toBeUndefined()

    fs.rmdirSync(indexFile())
    putIndex([seed('open')], 'open')
    await click(button('Zkusit znovu'))
    await until(() => expect(find('h1')?.textContent).toBe('Name open'))
    expect(document.body.textContent).not.toContain(cs.desktop.competition.loadFailed)
  })

  it('says what was repaired until dismissed, each notice on its own', async () => {
    // Only folders named like this are recovered; `$&` is special in a replacement text.
    seed('comp-1790000000000-aaaaaa', { name: '$& Brno' })
    fs.writeFileSync(indexFile(), '{"competitions":[{"id":"comp-17')
    fs.writeFileSync(configFile(), '{"loc')
    await openPage()
    const notices = () => [...document.querySelectorAll('main [role="alert"]')].map((a) => a.textContent ?? '')
    await until(() => expect(notices()).toHaveLength(2))
    const copy = fs.readdirSync(sessions()).find((f) => f.includes('damaged'))!
    expect(notices()[0]).toBe(
      'Seznam soutěží byl poškozený, proto jsme ho sestavili znovu ze složek soutěží. '
      + `Počet nalezených soutěží: 1. Poškozený soubor jsme uložili jako ${copy}.`
      + 'U těchto soutěží neznáme disciplínu a zobrazují se jako Rally. Než je otevřete, zkontrolujte ji: $& Brno',
    )
    expect(notices()[1]).toMatch(/Mapové klíče prosím zadejte znovu v menu Nastavení\..*config.*damaged/)

    await click(find('main [role="alert"] button[aria-label="Zavřít"]'))
    expect(notices()).toHaveLength(1)
    await openPage() // coming back from an app
    await until(() => expect(notices()).toHaveLength(1))
    expect(notices()[0]).toContain('Mapové klíče')
  })

  it('says that the settings were restored', async () => {
    await bridge.setConfig('locale', 'cz')
    fs.writeFileSync(configFile(), '{"loc')
    await openPage()
    await until(() => expect(document.body.textContent).toContain('Obnovili jsme naposledy uložené nastavení'))
  })

  it('says nothing when all is well', async () => {
    putIndex([seed('open')], 'open')
    await openPage()
    expect(find('main [role="alert"]')).toBeNull()
  })
})

// The dialog and the banner are those of the web, tested in cleanup.test.tsx. Here:
// what depends on the main process. The list is as old as the open dialog, and the
// files can change meanwhile (2026-12-23).
describe('clean-up', () => {
  /** What the main process was asked to delete. */
  const deleted: string[] = []
  /** Fails this many times before it deletes `id`. */
  let failures: Record<string, number>
  beforeEach(() => {
    deleted.length = 0
    failures = {}
    const real = bridge.competitions
    bridge = { ...bridge, competitions: { ...real, delete: async (id) => {
      if ((failures[id] ?? 0) > 0) { failures[id]--; throw new Error('EBUSY') }
      deleted.push(id)
      return real.delete(id)
    } } }
  })
  const review = async () => {
    await click(button('Vyčistit'))
    await until(() => expect(dialog()).not.toBeNull())
  }
  const confirm = () => click(button(/^Trvale smazat/))
  const listed = () => [...dialog()!.querySelectorAll('li')].map((li) => li.textContent ?? '')

  it('lists name, last change and photos, and deletes nothing before confirmation', async () => {
    putIndex([seed('open', { changed: 60 }), seed('stale', { changed: 45, photos: 12 }), seed('early', { changed: 2 })], 'open')
    await openPage()
    await review()
    expect(listed()).toEqual([expect.stringMatching(/^Name stale.*Fotek: 12/)])
    expect(listed()[0]).toContain(new Date(daysAgo(45)).toLocaleDateString('cs-CZ'))
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Zrušit'))
    expect(ids()).toEqual(['open', 'stale', 'early'])

    await until(() => expect(dialog()).toBeNull())
    await review()
    await confirm()
    await until(() => expect(dialog()).toBeNull())
    expect(ids()).toEqual(['open', 'early'])
    expect(button('Vyčistit')).toBeUndefined()
  })

  it('does not offer the competition this page has open, whatever the main process says', async () => {
    putIndex([seed('open', { changed: 60 }), seed('stale', { changed: 45 })], 'open')
    const real = bridge.competitions
    bridge = { ...bridge, competitions: { ...real, cleanupCandidates: async () => {
      const [stale] = await real.cleanupCandidates()
      return [stale, { ...stale, competition: { ...stale.competition, id: 'open', name: 'Name open' } }]
    } } }
    await openPage()
    await review()
    expect(listed()).toEqual([expect.stringContaining('Name stale')])
  })

  it('withdraws the offer once the competition is opened', async () => {
    putIndex([seed('open'), seed('stale', { changed: 45 })], 'open')
    await openPage()
    expect(button('Vyčistit')).toBeDefined()
    await click(row('stale')!.querySelector<HTMLElement>('button'))
    await until(() => expect(button('Vyčistit')).toBeUndefined())
  })

  it('spares what was opened or changed since it was listed, and offers a retry only for a failure', async () => {
    const open = seed('open', { changed: 60 })
    const [opened, edited, stuck] = [seed('opened', { changed: 50 }), seed('edited', { changed: 48 }), seed('stuck', { changed: 45 })]
    putIndex([open, opened, edited, stuck], 'open')
    failures.stuck = 1
    await openPage()
    await review()
    expect(listed()).toHaveLength(3)
    // `open` is a candidate from now on, but the user never saw it listed.
    putIndex([open, opened, { ...edited, lastModified: daysAgo(40) }, stuck], 'opened')
    await confirm()
    await until(() => expect(dialog()!.textContent).toMatch(/Nepodařilo se smazat: Name stuck\./))
    expect(dialog()!.textContent).toMatch(/Ponecháno: Name opened, Name edited\./)
    expect(listed()).toEqual([expect.stringContaining('Name stuck')])
    expect(ids()).toEqual(['open', 'opened', 'edited', 'stuck'])

    await confirm()
    await until(() => expect(dialog()).toBeNull())
    expect(deleted).toEqual(['stuck'])
    expect(ids()).toEqual(['open', 'opened', 'edited'])
  })

  it('spares a competition whose route was changed since, which only the disk knows', async () => {
    putIndex([seed('open'), seed('stale', { changed: 45 })], 'open')
    await openPage()
    await review()
    const corridors = path.join(sessions(), 'competitions', 'stale', 'corridors')
    fs.mkdirSync(corridors)
    fs.writeFileSync(path.join(corridors, 'session.json'), JSON.stringify({ updatedAt: daysAgo(0) }))
    await confirm()
    await until(() => expect(dialog()!.textContent).toContain('Ponecháno: Name stale.'))
    expect(deleted).toEqual([])
    // Nothing is left to confirm, and the next clean-up starts from scratch.
    expect(button(/^Trvale smazat/)).toBeUndefined()
    await click([...dialog()!.querySelectorAll('button')].find((b) => b.textContent === 'Zavřít'))
    await until(() => expect(dialog()).toBeNull())
    expect(button('Vyčistit')).toBeUndefined()
  })

  it('counts a competition deleted by a second copy of the app as deleted', async () => {
    const [open, gone, stale] = [seed('open'), seed('gone', { changed: 50 }), seed('stale', { changed: 45 })]
    putIndex([open, gone, stale], 'open')
    await openPage()
    await review()
    putIndex([open, stale], 'open')
    await confirm()
    await until(() => expect(dialog()).toBeNull())
    expect(deleted).toEqual(['stale'])
  })

  it('shows the creation date when the last change cannot be read', async () => {
    putIndex([seed('open'), seed('broken', { lastModified: 'nonsense' })], 'open')
    await openPage()
    expect(row('broken')!.textContent).toContain(new Date(daysAgo(90)).toLocaleDateString('cs-CZ'))
    await review()
    expect(listed()[0]).toContain(new Date(daysAgo(90)).toLocaleDateString('cs-CZ'))
    expect(document.body.textContent).not.toContain('Invalid Date')
  })
})

describe('a competition in a file (2026-12-29)', () => {
  it('shows the native window next to the working folder, and a closed one changes nothing', async () => {
    putIndex([seed('open'), seed('other')], 'open')
    await openPage()
    const before = index()
    const pickFile = vi.fn(async (options: { defaultPath: string }) => { void options; return { canceled: true, filePaths: [] as string[] } })
    main.user.pickFile = pickFile
    await click(find('[data-action="open-file"]'))
    await until(() => expect(find('[data-action="open-file"]')!.hasAttribute('disabled')).toBe(false))
    expect(pickFile).toHaveBeenCalledOnce()
    expect(find('[data-project-dialog]')).toBeNull()
    expect(index()).toEqual(before)
  })

  it('goes straight to the form for a new competition: the library keeps the old one', async () => {
    putIndex([seed('open', { photos: 2 })], 'open')
    await openPage()
    await click(button('Začít novou soutěž') ?? button(/Nová soutěž|novou soutěž/))
    await until(() => expect(find('main form')).not.toBeNull())
    expect(find('[data-project-dialog]')).toBeNull()
  })

  it('removes a half-opened competition through the main process before it is shown', async () => {
    const half = seed('comp-1790000000000-halfxx', { photos: 2 })
    fs.rmSync(path.join(sessions(), 'competitions', half.id, 'session.json')) // written last, so the crash came before
    putIndex([seed('open'), half], half.id)
    fs.writeFileSync(path.join(sessions(), 'opening-projects.json'), JSON.stringify({ ids: [half.id] }))
    await openPage()
    expect(ids()).toEqual(['open'])
    expect(row(half.id)).toBeNull()
    expect(fs.existsSync(path.join(sessions(), 'competitions', half.id, 'photos', 'p0.jpg'))).toBe(false)
    expect(readJson<{ ids: string[] }>(path.join(sessions(), 'opening-projects.json')).ids).toEqual([])
  })

  it('saves every row of the library', async () => {
    putIndex([seed('open'), seed('other', { name: 'Loňská' })], 'open')
    await openPage()
    const save = row('other')!.querySelector<HTMLElement>('[data-action="save-file"]')!
    expect(save.getAttribute('aria-label')).toBe('Uložit soutěž Loňská do souboru')
    await click(save)
    expect(find('[data-project-dialog="save"]')).not.toBeNull()
  })
})

it('has a web text behind every Windows wording, with nothing left untranslated', () => {
  const texts = (o: object, at = ''): [string, string][] =>
    Object.entries(o).flatMap(([k, v]) => (typeof v === 'string' ? [[at + k, v] as [string, string]] : texts(v, `${at}${k}.`)))
  for (const locale of [cs, en]) {
    const web = new Set(texts({ ...locale, desktop: {} }).map(([key]) => key))
    const own = texts(locale.desktop)
    expect(own.filter(([key]) => !web.has(key))).toEqual([])
    // What Windows really shows: the web text wherever it has no wording of its own.
    // Left out: two sections about the browser itself, and what is said about another tab
    // or a refused storage. None of them is ever shown on Windows.
    const shown = texts({ ...locale, desktop: {} })
      .filter(([key]) => !/^(measuring\.|app\.browserUnsupported\.|competition\.(delete(OpenElsewhere|Waiting|StillSaving|Busy)|load(Busy|Refused)|actionBusy)$)/.test(key) && !own.some(([k]) => k === key))
    expect([...own, ...shown].filter(([, text]) => /prohlížeč|browser|\bkart|\btab/i.test(text))).toEqual([])
  }
})
