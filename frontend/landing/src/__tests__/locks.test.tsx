/**
 * The start page and other tabs, regressions of 2026-12-29:
 *  - STO-10: the list was read and written back without a lock, so of two changes
 *    made at once one was lost;
 *  - STO-11: a competition open in another tab was deleted under its hands.
 */
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { CandidateSparedError, type CompetitionMetadata } from '@airq/competitions'
import { createCompetitionTab } from '@airq/shared-storage'
import { FakeBrowser, installLocks, type FakePage } from '../../../shared-storage/__tests__/support/fakeBrowser'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'
import { DeleteDialog } from '../components/DeleteDialog'
import { I18nProvider } from '../contexts/I18nContext'
import { LandingStorage } from '../services/landingStorage'

const A = 'comp-1790000000000-aaaaaa'
const B = 'comp-1780000000000-bbbbbb'
let opfs: MemoryDirectory
let browser: FakeBrowser
let startPage: FakePage
let undo: Array<() => void>

const entry = (id: string, name: string, lastModified = '2026-12-01T00:00:00.000Z') => ({
  id, name, discipline: 'rally' as const, createdAt: '2026-11-01T00:00:00.000Z', lastModified, photoCount: 0, isActive: id === A,
})
const stored = async () => JSON.parse((await opfs.text('competitions-index.json'))!)
const names = async () => (await stored()).competitions.map((c: CompetitionMetadata) => c.name).sort()

/** Open a competition in another tab, as one of the two apps does. */
async function openInApp(app: 'map' | 'editor', id: string) {
  const tab = createCompetitionTab(browser.open(app).environment, vi.fn(), vi.fn())
  await tab.start(app, id)
  return tab
}

beforeEach(async () => {
  opfs = new MemoryDirectory()
  browser = new FakeBrowser()
  startPage = browser.open('start page')
  undo = [installOpfs(async () => opfs), installLocks(startPage)]
  for (const id of [A, B]) await opfs.putText(`competitions/${id}/session.json`, '{}')
  await opfs.putText('competitions-index.json', JSON.stringify({
    competitions: [entry(A, 'Plzeň'), entry(B, 'Brno')], activeCompetitionId: A, version: 1,
  }))
})
afterEach(() => {
  undo.forEach((run) => run())
  vi.restoreAllMocks()
})

describe('the list of competitions has one writer at a time (STO-10, 2026-12-29)', () => {
  it('keeps every one of several changes made at once', async () => {
    const [one, two] = [new LandingStorage(), new LandingStorage()]
    await Promise.all([
      one.createCompetition('Nová 1'),
      two.createCompetition('Nová 2'),
      one.setDiscipline(B, 'precision'),
      two.rename(A, 'Plzeň 2027'),
    ])
    expect(await names()).toEqual(['Brno', 'Nová 1', 'Nová 2', 'Plzeň 2027'])
    expect((await stored()).competitions.find((c: CompetitionMetadata) => c.id === B).discipline).toBe('precision')
  })

  it('loses nothing when a deletion meets a new competition', async () => {
    const [one, two] = [new LandingStorage(), new LandingStorage()]
    const [, created] = await Promise.all([one.deleteCompetition(A), two.createCompetition('Nová')])
    expect(await names()).toEqual(['Brno', 'Nová'])
    expect((await stored()).activeCompetitionId).toBe(created.id)
  })

  it('takes the lock of a competition before that of the list, never after it', async () => {
    const storage = new LandingStorage()
    await storage.rename(B, 'Brno 2027')
    await storage.deleteCompetition(A)
    await storage.createCompetition('Nová')
    await storage.setActive(B)
    expect(browser.outOfOrder).toEqual([])
    const kinds = browser.log.map((l) => l.replace(/^start page:airq-/, '').replace(/-comp-.*/, ''))
    // The deletion: both apps, the saves, and only then the list.
    expect(kinds.join(' ')).toContain('tab-map tab-editor session competitions-index')
    expect(browser.held).toEqual([])
  })
})

describe('deleting a competition that is open in another tab (STO-11, 2026-12-29)', () => {
  it('closes it there first, then deletes it', async () => {
    const editor = await openInApp('editor', A)
    const storage = new LandingStorage()
    expect(await storage.openElsewhere(A)).toEqual(['editor'])
    await storage.deleteCompetition(A)
    expect(editor.getState()).toMatchObject({ phase: 'moved', reason: 'delete' })
    expect(await names()).toEqual(['Brno'])
    expect(await opfs.text(`competitions/${A}/session.json`)).toBeNull()
  })

  // Review of 2026-12-29: opening a file deleted work done in another tab after the user
  // had agreed to lose what was there before.
  describe('only as the user knew it when they agreed', () => {
    const edit = (version: number) => opfs.putText(`competitions/${A}/session.json`, JSON.stringify({ version, updatedAt: 'x' }))

    it('deletes it when nothing has happened, the tab they knew of included', async () => {
      const editor = await openInApp('editor', A)
      const storage = new LandingStorage()
      const agreed = await storage.readState(A)
      expect(agreed.openIn).toEqual(['editor'])
      expect(await storage.deleteUnchanged(A, agreed)).toBe('deleted')
      expect(editor.getState()).toMatchObject({ phase: 'moved', reason: 'delete' })
      expect(await names()).toEqual(['Brno'])
      expect(browser.held).toEqual([])
    })

    it('keeps it after an edit, and leaves the tab open that made it', async () => {
      const editor = await openInApp('editor', A)
      const storage = new LandingStorage()
      const agreed = await storage.readState(A)
      await edit(2)
      expect(await storage.deleteUnchanged(A, agreed)).toBe('changed')
      expect(editor.getState()).toEqual({ phase: 'open' })
      expect(await names()).toEqual(['Brno', 'Plzeň'])
    })

    it('keeps it when it was opened in a tab they did not know of', async () => {
      const storage = new LandingStorage()
      const agreed = await storage.readState(A)
      const map = await openInApp('map', A)
      expect(await storage.deleteUnchanged(A, agreed)).toBe('changed')
      expect(map.getState()).toEqual({ phase: 'open' })
    })

    it('looks once more when nobody can write any more', async () => {
      const storage = new LandingStorage()
      const agreed = await storage.readState(A)
      const request = startPage.locks.request.bind(startPage.locks)
      // A save that was waiting for the same lock and got it just before us.
      vi.spyOn(startPage.locks, 'request').mockImplementation((async (name: string, ...rest: unknown[]) => {
        if (name === `airq-session-${A}`) await edit(2)
        return (request as (...args: unknown[]) => Promise<unknown>)(name, ...rest)
      }) as typeof startPage.locks.request)
      expect(await storage.deleteUnchanged(A, agreed)).toBe('changed')
      expect(await names()).toEqual(['Brno', 'Plzeň'])
      expect(browser.held).toEqual([])
    })
  })

  it('leaves a tab with another competition alone', async () => {
    const map = await openInApp('map', B)
    await new LandingStorage().deleteCompetition(A)
    expect(map.getState()).toEqual({ phase: 'open' })
  })

  it('gives the locks back when the deletion fails', async () => {
    const folder = (opfs.children.get('competitions') as MemoryDirectory).children.get(A) as MemoryDirectory
    folder.removeEntry = async () => { throw new DOMException('in use', 'NoModificationAllowedError') }
    await expect(new LandingStorage().deleteCompetition(A)).rejects.toThrow(/not fully deleted/)
    expect(browser.held).toEqual([])
    expect(await names()).toEqual(['Brno', 'Plzeň'])
  })

  // Review of 2026-12-29: the deletion waited without a limit for the save the hung tab
  // was in the middle of, and its dialog cannot be closed meanwhile.
  describe('while another tab hangs in the middle of a save', () => {
    beforeEach(() => { vi.useFakeTimers() })
    afterEach(() => { vi.useRealTimers() })
    /** Hold the lock of a save of A for ever. */
    const hang = (page: FakePage) => {
      void page.locks.request(`airq-session-${A}`, () => new Promise(() => {})).catch(() => {})
    }

    it('deletes it when that tab is the editor', async () => {
      await openInApp('editor', A)
      const editor = browser.pages.at(-1)!
      hang(editor)
      editor.freeze()
      const deleted = vi.fn()
      void new LandingStorage().deleteCompetition(A).then(deleted)
      await vi.advanceTimersByTimeAsync(6_000)
      expect(deleted).toHaveBeenCalled()
      expect(await names()).toEqual(['Brno'])
    })

    it('fails and keeps the competition when it is a start page', async () => {
      hang(browser.open('other start page'))
      const failed = vi.fn()
      void new LandingStorage().deleteCompetition(A).catch(failed)
      await vi.advanceTimersByTimeAsync(11_000)
      expect(failed).toHaveBeenCalledWith(expect.objectContaining({ name: 'TimeoutError' }))
      expect(await names()).toEqual(['Brno', 'Plzeň'])
      expect(browser.held).toHaveLength(1)
    })
  })

  it('the clean-up leaves it alone while it is open', async () => {
    const old = '2026-09-01T00:00:00.000Z'
    await opfs.putText(`competitions/${B}/session.json`, JSON.stringify({ updatedAt: old }))
    await opfs.putText('competitions-index.json', JSON.stringify({
      competitions: [entry(A, 'Plzeň'), { ...entry(B, 'Brno', old), createdAt: old }], activeCompetitionId: A, version: 1,
    }))
    const storage = new LandingStorage()
    const [listed] = await storage.getCleanupCandidates(await storage.withRealDates(await storage.getIndex()))
    expect(listed.competition.id).toBe(B)

    const map = browser.open('map')
    await createCompetitionTab(map.environment, vi.fn(), vi.fn()).start('map', B)
    await expect(storage.cleanUpCompetition(listed)).rejects.toBeInstanceOf(CandidateSparedError)
    expect(await names()).toEqual(['Brno', 'Plzeň'])

    map.close()
    await storage.cleanUpCompetition(listed)
    expect(await names()).toEqual(['Plzeň'])
  })

  it('the question names the app, so that the user can go there and look', async () => {
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    const show = (apps: ('map' | 'editor')[]) => act(async () => root.render(
      <I18nProvider>
        <DeleteDialog key={apps.join()} competition={entry(A, 'Plzeň')} openElsewhere={async () => apps} onConfirm={async () => {}} onClose={() => {}} />
      </I18nProvider>,
    ))
    await show(['map', 'editor'])
    expect(document.querySelector('[role="alert"]')!.textContent).toContain('(Umístění fotek, Foto editor)')
    await show([])
    expect(document.querySelector('[role="alert"]')).toBeNull()
    await act(async () => root.unmount())
  })
})

