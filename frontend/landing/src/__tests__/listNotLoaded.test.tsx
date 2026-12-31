/**
 * "The list of competitions could not be loaded" on the live page, 2026-12-31. One text
 * covered every reason, and several of them were no reason to hide the list:
 *  - another tab held the lock of the list and hung;
 *  - one competition, or the clean-up before the list, failed or never ended;
 *  - the browser cannot write files (iPhone before iOS 26) or refuses its storage.
 *
 * The real page over the real storage code; the browser's files and locks are stand-ins.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { FakeBrowser, installLocks } from '../../../shared-storage/__tests__/support/fakeBrowser'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'
import cs from '../locales/cs.json'

const INDEX = 'competitions-index.json'
const BACKUP = 'competitions-index.bak.json'
const LOCK = 'airq-competitions-index'
const A = 'comp-1790000000000-aaaaaa'
const B = 'comp-1780000000000-bbbbbb'

let opfs: MemoryDirectory
let browser: FakeBrowser
let undo: Array<() => void>
let container: HTMLElement
let root: Root

const entry = (id: string, name: string) => ({
  id, name, discipline: 'rally', createdAt: new Date().toISOString(), lastModified: new Date().toISOString(), photoCount: 0, isActive: id === A,
})
const list = JSON.stringify({ competitions: [entry(A, 'Plzeň'), entry(B, 'Brno')], activeCompetitionId: A, version: 1 })

/** Another tab takes the lock of the list and never gives it back. */
const hangWithTheList = () => {
  void browser.open('hung tab').locks.request(LOCK, () => new Promise(() => {})).catch(() => {})
}
/** Mount the page as after a reload. `prepare` gets its storage before the page asks it. */
const openPage = async (prepare?: (storage: (typeof import('../services/landingStorage'))['landingStorage']) => void) => {
  vi.resetModules()
  const [{ default: App }, { I18nProvider }, { landingStorage }] = await Promise.all([
    import('../App'), import('../contexts/I18nContext'), import('../services/landingStorage'),
  ])
  prepare?.(landingStorage)
  await act(async () => root.render(<I18nProvider><App /></I18nProvider>))
}
/** Wait for the condition; the default is well under the 10 s after which a lock is given up. */
const until = (check: () => void, timeout = 5_000) => vi.waitFor(async () => { await act(async () => {}); check() }, { timeout })
const text = () => container.textContent ?? ''
const button = (label: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === label)!
const click = (el: HTMLElement) => act(async () => el.click())

beforeAll(async () => {
  await import('../App') // the first import of Material UI takes seconds
}, 60_000)
beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  vi.spyOn(console, 'warn').mockImplementation(() => {})
  localStorage.clear()
  sessionStorage.clear()
  opfs = new MemoryDirectory()
  browser = new FakeBrowser()
  undo = [installOpfs(async () => opfs), installLocks(browser.open('start page'))]
  for (const id of [A, B]) await opfs.putText(`competitions/${id}/session.json`, '{}')
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  undo.forEach((run) => run())
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('while another tab holds the list and hangs', { timeout: 60_000 }, () => {
  it('shows an intact list at once and writes nothing', async () => {
    await opfs.putText(INDEX, list)
    hangWithTheList()
    await openPage()
    await until(() => expect(container.querySelector('h1')?.textContent).toBe('Plzeň'))
    await until(() => expect(container.querySelector('[data-card="map"]')).not.toBeNull())
    expect(container.querySelector<HTMLButtonElement>('[data-card="map"]')!.disabled).toBe(false)
    expect(await opfs.text(INDEX)).toBe(list)
    expect(await opfs.text(BACKUP)).toBeNull()
  })

  it('opens an older competition too, on this page only', async () => {
    await opfs.putText(INDEX, list)
    hangWithTheList()
    await openPage()
    await until(() => expect(container.querySelector('h1')?.textContent).toBe('Plzeň'))
    await click(button('Starší soutěže (1)'))
    await until(() => expect(button('Otevřít')).toBeDefined())
    await click(container.querySelector<HTMLElement>(`[data-competition="${B}"] button`)!)
    await until(() => expect(container.querySelector('h1')?.textContent).toBe('Brno'))
    expect(await opfs.text(INDEX)).toBe(list)
  })

  it.each([['damaged', list.slice(0, 60)], ['empty', JSON.stringify({ competitions: [], activeCompetitionId: null, version: 1 })], ['missing', null]])(
    'says that another tab is in the way of a %s list, and changes nothing', async (_kind, stored) => {
      if (stored !== null) await opfs.putText(INDEX, stored)
      hangWithTheList()
      await openPage()
      await until(() => expect(text()).toContain(cs.competition.loadBusy), 15_000)
      expect(text()).toContain('lock / TimeoutError')
      expect(await opfs.text(INDEX)).toBe(stored)
    })

  it('says so when a change cannot be stored', async () => {
    await opfs.putText(INDEX, list)
    hangWithTheList()
    await openPage()
    await until(() => expect(button('Přesné létání')).toBeDefined())
    await click(button('Přesné létání'))
    await until(() => expect(text()).toContain(cs.competition.actionBusy), 15_000)
    expect(await opfs.text(INDEX)).toBe(list)
  })

  // The unlocked read must not be what a deletion decides by: the files would be gone
  // before the lock is asked for, and the entry would stay.
  it('deletes no files of a competition it cannot take out of the list', async () => {
    await opfs.putText(INDEX, list)
    hangWithTheList()
    vi.useFakeTimers()
    try {
      const { LandingStorage } = await import('../services/landingStorage')
      const failed = vi.fn()
      void new LandingStorage().deleteCompetition(B).catch(failed)
      await vi.advanceTimersByTimeAsync(25_000)
      expect(failed).toHaveBeenCalledWith(expect.objectContaining({ name: 'TimeoutError' }))
    } finally {
      vi.useRealTimers()
    }
    expect(await opfs.text(`competitions/${B}/session.json`)).toBe('{}')
  })
})

// 2026-12-31: it was remembered by the page only, so on the way back from a tool another
// competition was the open one again, with its Delete button.
describe('a competition opened while the list was held', () => {
  const C = 'comp-1770000000000-cccccc'
  const three = JSON.stringify({ competitions: [entry(A, 'Plzeň'), entry(B, 'Brno'), { ...entry(C, 'Cheb'), lastModified: '2099-01-01T00:00:00Z' }], activeCompetitionId: A, version: 1 })
  const activeIn = async () => (JSON.parse((await opfs.text(INDEX))!) as { activeCompetitionId: string }).activeCompetitionId
  /** The storage as a page just loaded in this tab has it. */
  const newPage = async () => {
    vi.resetModules()
    return new (await import('../services/landingStorage')).LandingStorage()
  }
  /** Open B while another tab holds the list for a while. */
  const openWhileHeld = async () => {
    await opfs.putText(INDEX, three)
    await opfs.putText(`competitions/${C}/session.json`, '{}')
    let release!: () => void
    void browser.open('slow tab').locks.request(LOCK, () => new Promise<void>((done) => { release = done }))
    await (await newPage()).setActive(B)
    release()
    expect(await activeIn()).toBe(A)
  }

  it('is still the open one on the way back from a tool', async () => {
    await openWhileHeld()
    expect((await (await newPage()).getIndex()).activeCompetitionId).toBe(B)
    // Reading writes nothing; the next change does.
    expect(await activeIn()).toBe(A)
    await (await newPage()).setDiscipline(C, 'precision')
    expect(await activeIn()).toBe(B)
    expect(sessionStorage).toHaveLength(0)
  })

  it('stays open when the one the list named is deleted, without a jump to a third one', async () => {
    await openWhileHeld()
    expect(await (await newPage()).deleteCompetition(A)).toEqual({ activeCompetitionId: B })
    expect(await activeIn()).toBe(B)
  })

  // 2026-12-31: the tab that deleted A put C in its place, and this one jumped to C.
  it('stays open when another tab deletes the one the list named, until somebody chooses again', async () => {
    await openWhileHeld()
    const without = { ...JSON.parse(three), activeCompetitionId: C }
    without.competitions = without.competitions.filter((c: { id: string }) => c.id !== A)
    await opfs.putText(INDEX, JSON.stringify(without))
    const page = await newPage()
    expect((await page.getIndex()).activeCompetitionId).toBe(B)
    await page.rename(B, 'Brno 2027')
    expect(await activeIn()).toBe(B)

    // From then on C counts as the one B is open instead of, so a later choice wins again.
    await openWhileHeld()
    await opfs.putText(INDEX, JSON.stringify(without))
    expect((await page.getIndex()).activeCompetitionId).toBe(B)
    await opfs.putText(INDEX, JSON.stringify({ ...without, competitions: [...without.competitions, entry('comp-1760000000000-dddddd', 'Zlín')], activeCompetitionId: 'comp-1760000000000-dddddd' }))
    expect((await page.getIndex()).activeCompetitionId).toBe('comp-1760000000000-dddddd')
  })

  // 2026-12-31: with A gone meanwhile, B took the place of the one the user had just made.
  it.each(['created', 'opened from a file'] as const)('gives way to a competition %s here after another tab has deleted the one the list named', async (how) => {
    await openWhileHeld()
    const { competitions, ...rest } = JSON.parse(three)
    await opfs.putText(INDEX, JSON.stringify({ ...rest, activeCompetitionId: C, competitions: competitions.filter((c: { id: string }) => c.id !== A) }))
    const page = await newPage()
    let id: string
    if (how === 'created') ({ id } = await page.createCompetition('Zlín'))
    else {
      const [{ defaultLocks, storedList }, { initStorage }] = await Promise.all([import('../../../shared-project-file/src/places'), import('@airq/shared-storage')])
      id = 'comp-1800000000000-eeeeee'
      await opfs.putText(`competitions/${id}/session.json`, '{}')
      await storedList(await initStorage(), defaultLocks).add({ ...entry(id, 'Zlín'), discipline: 'rally' })
    }
    expect((await page.getIndex()).activeCompetitionId).toBe(id)
    await page.rename(C, 'Cheb 2027')
    expect(await activeIn()).toBe(id)
  })

  it('is not offered for cleaning up', async () => {
    await openWhileHeld()
    const old = { ...entry(B, 'Brno'), discipline: 'rally' as const, lastModified: '2020-01-01T00:00:00Z' }
    await opfs.putText(INDEX, JSON.stringify({ competitions: [entry(A, 'Plzeň'), old], activeCompetitionId: A, version: 1 }))
    const page = await newPage()
    const candidate = { competition: old, changedAt: Date.parse(old.lastModified), reason: 'age' as const }
    await expect(page.cleanUpCompetition(candidate)).rejects.toMatchObject({ name: 'CandidateSparedError' })
    expect(await opfs.text(`competitions/${B}/session.json`)).toBe('{}')
  })

  it('gives way to a later choice, here or in another tab', async () => {
    await openWhileHeld()
    await opfs.putText(INDEX, JSON.stringify({ ...JSON.parse(three), activeCompetitionId: C }))
    expect((await (await newPage()).getIndex()).activeCompetitionId).toBe(C)

    await openWhileHeld()
    await (await newPage()).setActive(A)
    expect((await (await newPage()).getIndex()).activeCompetitionId).toBe(A)
  })

  it('is forgotten when it is deleted', async () => {
    await openWhileHeld()
    await opfs.putText(INDEX, list.replaceAll(B, C))
    expect((await (await newPage()).getIndex()).activeCompetitionId).toBe(A)
    expect(sessionStorage).toHaveLength(0)
  })
})

describe('a loaded list stays on the page', { timeout: 60_000 }, () => {
  it.each(['getProgress', 'withRealDates', 'getCleanupCandidates'] as const)('when %s fails', async (step) => {
    await opfs.putText(INDEX, list)
    await openPage((storage) => { vi.spyOn(storage, step).mockRejectedValue(new Error('one competition')) })
    await until(() => expect(container.querySelector('[data-card="map"]')).not.toBeNull())
    await until(() => expect(storageIsQuiet()).toBe(true))
    expect(text()).toContain('Plzeň')
    expect(text()).not.toContain('nepodařilo načíst. Uložená')
  })

  it.each([
    ['never ends', () => new Promise<void>(() => {})],
    ['fails', () => Promise.reject(new Error('clean-up'))],
  ])('when the clean-up of interrupted openings %s', async (_how, cleanUp) => {
    await opfs.putText(INDEX, list)
    await openPage((storage) => { vi.spyOn(storage, 'removeInterruptedOpenings').mockImplementation(cleanUp) })
    await until(() => expect(container.querySelector('h1')?.textContent).toBe('Plzeň'))
  })

  it('and is loaded again after a clean-up that ended late', async () => {
    await opfs.putText(INDEX, list)
    let end!: () => void
    await openPage((storage) => {
      vi.spyOn(storage, 'removeInterruptedOpenings').mockReturnValue(new Promise<void>((done) => { end = done }))
    })
    await until(() => expect(text()).toContain('Starší soutěže (1)'))
    const { competitions, ...rest } = JSON.parse(list)
    await opfs.putText(INDEX, JSON.stringify({ ...rest, competitions: competitions.slice(0, 1) }))
    end()
    await until(() => expect(text()).not.toContain('Starší soutěže'))
  })
})

/** Nothing is being loaded any more: the buttons of the older competitions are free. */
const storageIsQuiet = () => container.querySelector('main [role="status"]') === null

describe('says what is wrong', { timeout: 60_000 }, () => {
  /** The page in a browser of this kind. */
  const as = (userAgent: string, maxTouchPoints = 0) => {
    const { userAgent: original } = navigator
    Object.defineProperty(navigator, 'userAgent', { configurable: true, value: userAgent })
    Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: maxTouchPoints })
    undo.push(() => {
      Object.defineProperty(navigator, 'userAgent', { configurable: true, value: original })
      Reflect.deleteProperty(navigator, 'maxTouchPoints')
    })
  }
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_5 like Mac OS X) AppleWebKit/605.1.15 Version/18.5 Mobile/15E148 Safari/604.1'
  const IPAD = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.5 Safari/605.1.15'
  const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 Chrome/108.0.0.0 Mobile Safari/537.36'

  it.each([
    ['an iPhone', IPHONE, 5, cs.app.browserUnsupported.ios, false],
    ['an iPad', IPAD, 5, cs.app.browserUnsupported.ios, false],
    ['an Android phone', ANDROID, 5, cs.app.browserUnsupported.android, false],
    ['a Mac', IPAD, 0, cs.app.browserUnsupported.computer, true],
  ])('in a browser that cannot write files: %s', async (_device, userAgent, touch, advice, hasDownload) => {
    undo.push(installOpfs(async () => opfs, { canWrite: false }))
    as(userAgent, touch)
    await openPage()
    await until(() => expect(text()).toContain(advice))
    expect(text()).toContain('browser / createWritable')
    expect(container.querySelector('a[href*="releases"]') !== null).toBe(hasDownload)
  })

  it('when the browser refuses its storage', async () => {
    undo.push(installOpfs(async () => { throw new DOMException('Plzeň', 'SecurityError') }))
    await openPage()
    await until(() => expect(text()).toContain(cs.competition.loadRefused))
    expect(text()).toContain('open-storage / SecurityError')
    // Not only a private window can be the reason (review of 2026-12-31).
    expect(text()).toContain('Uložená data zůstala beze změny.')
    expect(text()).toContain('Pokud už v běžném jste, restartujte prohlížeč')
    expect(text()).not.toContain('Plzeň')
  })

  it('when the first list cannot be written', async () => {
    opfs = new MemoryDirectory()
    const file = await opfs.getFileHandle(INDEX, { create: true })
    opfs.children.clear()
    file.createWritable = async () => { throw new DOMException('Plzeň', 'NoModificationAllowedError') }
    const { getFileHandle } = opfs
    opfs.getFileHandle = async (name, options) => (name === INDEX && options?.create ? file : getFileHandle.call(opfs, name, options))
    await openPage()
    await until(() => expect(text()).toContain(cs.competition.loadFailed))
    expect(text()).toContain('write-list / NoModificationAllowedError')
    expect(text()).not.toContain('Plzeň')
  })

  it('when the list cannot be read', async () => {
    const file = await opfs.putText(INDEX, list)
    file.readError = new DOMException('Plzeň', 'NotReadableError')
    await openPage()
    await until(() => expect(text()).toContain(cs.competition.loadFailed))
    expect(text()).toContain('read-list / NotReadableError')
    expect(text()).not.toContain('Plzeň')
  })
})
