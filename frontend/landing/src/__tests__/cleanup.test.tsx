import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { CompetitionMetadata, CompetitionsIndex } from '@airq/competitions'
import { createMockStorage, type MockDir } from './support/mockStorage'

// Regressions, 2026-12-23: UX-N06 / STO-N12 / SEC-N10. The start page offered
// competitions by creation date, showed a "Clean up" button that did nothing
// when only the active one was old, asked with a bare count instead of names,
// and reported a delete as done although files were left on disk.
//
// The whole page runs on the real LandingStorage over an in-memory store.

vi.setConfig({ testTimeout: 60_000, hookTimeout: 60_000 })

vi.mock('@airq/shared-storage', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@airq/shared-storage')>()),
  initStorage: vi.fn(),
}))

const INDEX_FILE = 'competitions-index.json'
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString()

let mock: ReturnType<typeof createMockStorage>
let root: Root
let container: HTMLElement

/** Put one competition on disk; returns its index entry. Ages are in days. */
async function seed(id: string, created: number, changed: number, photos = 0): Promise<CompetitionMetadata> {
  const { storage, root: disk } = mock
  const all = await storage.getDirectoryHandle(disk, 'competitions', { create: true })
  const dir = await storage.getDirectoryHandle(all, id, { create: true })
  await storage.writeJSON(dir, 'session.json', { competition_name: `Name ${id}` })
  const photosDir = await storage.getDirectoryHandle(dir, 'photos', { create: true })
  for (let i = 0; i < photos; i++) (photosDir as MockDir).files.set(`photo-${i}`, 'bytes')
  return {
    id,
    name: `Name ${id}`,
    discipline: 'rally',
    createdAt: daysAgo(created),
    lastModified: daysAgo(changed),
    photoCount: 0,
    isActive: false,
  }
}

const folder = (id: string) => mock.root.children.get('competitions')!.children.get(id)!
const storedIds = () =>
  (mock.root.files.get(INDEX_FILE) as CompetitionsIndex).competitions.map((c) => c.id)

/** Store the index and mount the page in the given language. */
async function openPage(
  competitions: CompetitionMetadata[],
  activeCompetitionId: string | null,
  locale: 'cz' | 'en' = 'en',
) {
  mock.root.files.set(INDEX_FILE, { competitions, activeCompetitionId, version: 1 })
  window.localStorage.setItem('app-locale', locale)
  const { default: App } = await import('../App')
  const { I18nProvider } = await import('../contexts/I18nContext')
  await act(async () => {
    root.render(
      <I18nProvider>
        <App />
      </I18nProvider>,
    )
  })
  // The discipline toggle only becomes usable once the index has loaded.
  await vi.waitFor(() => expect(container.textContent).toContain('Name'), { timeout: 15_000 })
  await settle()
}

/** Let pending storage promises and the renders they cause finish. */
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 30)) })

const button = (label: RegExp) =>
  [...document.querySelectorAll('button')].find((b) => label.test(b.textContent ?? ''))
const click = async (label: RegExp) => {
  const target = button(label)
  if (!target) throw new Error(`No button ${label}`)
  await act(async () => { target.click() })
}
const dialog = () => document.querySelector<HTMLElement>('[role="dialog"]')

beforeEach(async () => {
  vi.resetModules()
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  Object.defineProperty(navigator, 'storage', {
    configurable: true,
    value: { getDirectory: async () => ({}) },
  })
  // The page asks whether the browser can write files as well (2026-12-31).
  vi.stubGlobal('FileSystemFileHandle', class { createWritable() {} })
  // The pre-fix page asked with window.confirm; answering "no" keeps it from
  // deleting so that the assertions below judge what it showed.
  window.confirm = vi.fn(() => false)
  mock = createMockStorage()
  const shared = await import('@airq/shared-storage')
  vi.mocked(shared.initStorage).mockResolvedValue(mock.storage)
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('start page clean-up', () => {
  it('offers nothing when only the active competition is old', async () => {
    await openPage([await seed('open', 60, 60), await seed('fresh', 1, 1)], 'open')
    expect(button(/^Clean up/)).toBeUndefined()
  })

  it('offers nothing for a competition created long ago but changed recently', async () => {
    await openPage([await seed('open', 1, 1), await seed('early', 60, 3)], 'open')
    expect(button(/^Clean up/)).toBeUndefined()
  })

  it('names what will be deleted and deletes only after confirmation', async () => {
    await openPage([await seed('open', 60, 60), await seed('stale', 60, 45, 7)], 'open')
    // Every button has an icon; these two were the only ones without (2026-12-29).
    for (const label of [/^Clean up/, /^Dismiss/]) expect(button(label)?.querySelector('svg')).toBeTruthy()
    await click(/^Clean up/)
    const text = dialog()?.textContent ?? ''
    expect(text).toContain('Name stale')
    expect(text).toContain(new Date(daysAgo(45)).toLocaleDateString('en-GB'))
    expect(text).toContain('Photos: 7')
    expect(text).not.toContain('Name open')
    expect(storedIds()).toEqual(['open', 'stale'])

    await click(/^Delete permanently/)
    await settle()
    expect(storedIds()).toEqual(['open'])
    expect(button(/^Clean up/)).toBeUndefined()
    expect(folder('open').files.has('session.json')).toBe(true)
  })

  it('names a competition whose files could not all be removed and retries it', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await openPage(
      [await seed('open', 1, 1), await seed('stuck', 60, 50, 2), await seed('stale', 60, 45)],
      'open',
    )
    // OPFS `clearDirectory` swallows failures: it resolves with files left over.
    const clear = mock.storage.clearDirectory
    let stuck = true
    mock.storage.clearDirectory = async (dir) => {
      if (stuck && dir.path.endsWith('/stuck')) return
      await clear(dir)
    }
    await click(/^Clean up/)
    await click(/^Delete permanently/)
    await settle()
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain('Name stuck')
    expect(storedIds()).toEqual(['open', 'stuck'])

    stuck = false
    await click(/^Delete permanently/)
    await settle()
    expect(storedIds()).toEqual(['open'])
  })

  it('shows which competition is being deleted and cannot be closed meanwhile', async () => {
    await openPage([await seed('open', 1, 1), await seed('stale', 60, 45)], 'open')
    const clear = mock.storage.clearDirectory
    let release = () => {}
    const gate = new Promise<void>((resolve) => { release = resolve })
    mock.storage.clearDirectory = async (dir) => { await gate; await clear(dir) }
    await click(/^Clean up/)
    await click(/^Delete permanently/)
    expect(dialog()?.querySelector('[role="status"]')?.textContent).toMatch(/1.*1.*Name stale/)
    expect(button(/^Cancel/)?.disabled).toBe(true)
    expect(button(/^Delete permanently/)?.disabled).toBe(true)
    release()
    await settle()
    expect(storedIds()).toEqual(['open'])
  })

  it('spares a competition that another tab made active while the dialog was open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const competitions = [await seed('open', 1, 1), await seed('stale', 60, 45)]
    await openPage(competitions, 'open')
    await click(/^Clean up/)
    mock.root.files.set(INDEX_FILE, { competitions, activeCompetitionId: 'stale', version: 1 })
    await click(/^Delete permanently/)
    await settle()
    expect(storedIds()).toEqual(['open', 'stale'])
    expect(folder('stale').files.has('session.json')).toBe(true)
  })

  // Review of the clean-up change, 2026-12-23: the list was loaded with the
  // page and nothing checked it again at the moment of deletion.
  it('spares a competition that another tab edited while the dialog was open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const [open, edited, stale] = [
      await seed('open', 1, 1), await seed('edited', 60, 50), await seed('stale', 60, 45),
    ]
    await openPage([open, edited, stale], 'open')
    await click(/^Clean up/)
    mock.root.files.set(INDEX_FILE, {
      competitions: [open, { ...edited, lastModified: daysAgo(0) }, stale],
      activeCompetitionId: 'open',
      version: 1,
    })
    await click(/^Delete permanently/)
    await settle()
    expect(storedIds()).toEqual(['open', 'edited'])
    expect(folder('edited').files.has('session.json')).toBe(true)
    expect(dialog()?.querySelector('[role="alert"]')?.textContent).toContain('Name edited')
  })

  // Review of PR #151, finding F4, 2026-12-23: the spared competition stayed
  // listed with its old date, so every "try again" was refused as well.
  it('names a spared competition but offers a retry only for a failed one', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const [open, edited, stuck] = [
      await seed('open', 1, 1), await seed('edited', 60, 50), await seed('stuck', 60, 45, 2),
    ]
    await openPage([open, edited, stuck], 'open')
    const clear = mock.storage.clearDirectory
    let locked = true
    mock.storage.clearDirectory = async (dir) => {
      if (locked && dir.path.endsWith('/stuck')) return
      await clear(dir)
    }
    await click(/^Clean up/)
    mock.root.files.set(INDEX_FILE, {
      competitions: [open, { ...edited, lastModified: daysAgo(0) }, stuck],
      activeCompetitionId: 'open',
      version: 1,
    })
    await click(/^Delete permanently/)
    await settle()
    const alerts = [...dialog()!.querySelectorAll('[role="alert"]')].map((a) => a.textContent)
    expect(alerts).toHaveLength(2)
    expect(alerts[0]).toMatch(/^Could not delete: Name stuck\./)
    expect(alerts[1]).toMatch(/^Kept: Name edited\./)
    expect([...dialog()!.querySelectorAll('li')].map((li) => li.textContent)).toEqual([
      expect.stringContaining('Name stuck'),
    ])

    // The retry now succeeds, so the dialog has nothing left to say.
    locked = false
    await click(/^Delete permanently \(1\)/)
    await settle()
    expect(storedIds()).toEqual(['open', 'edited'])
  })

  it('offers only "Close" when every listed competition was spared', async () => {
    const [open, edited] = [await seed('open', 1, 1), await seed('edited', 60, 50)]
    await openPage([open, edited], 'open', 'cz')
    await click(/^Vyčistit/)
    mock.root.files.set(INDEX_FILE, {
      competitions: [open, { ...edited, lastModified: daysAgo(0) }],
      activeCompetitionId: 'open',
      version: 1,
    })
    await click(/^Trvale smazat/)
    await settle()
    expect(dialog()?.textContent).toMatch(/Ponecháno: Name edited\./)
    expect(dialog()?.textContent).not.toMatch(/competition\.|\{\{/)
    expect(button(/^Trvale smazat/)).toBeUndefined()
    const close = button(/^Zavřít/)
    expect(close?.querySelector('svg')).toBeTruthy()
    await click(/^Zavřít/)
    await vi.waitFor(() => expect(dialog()).toBeNull())
    expect(storedIds()).toEqual(['open', 'edited'])
  })

  // Review of the clean-up change, 2026-12-23: the banner announced 1 old
  // competition, the dialog behind it deleted 3 and gave no reason for any.
  it('announces everything the dialog lists and says why each one is there', async () => {
    const recent = await Promise.all(
      Array.from({ length: 12 }, (_, i) => seed(`r${i}`, 20, i / 2)),
    )
    await openPage([await seed('stale', 60, 60), ...recent], 'r0')
    const banner = container.querySelector('[role="alert"]')?.textContent
    expect(banner).toMatch(/\b3\b.*30 days: 1\b.*10: 2\b/)

    await click(/^Clean up/)
    const rows = [...dialog()!.querySelectorAll('li')].map((li) => li.textContent)
    expect(rows).toHaveLength(3)
    expect(rows[0]).toMatch(/Name stale.*60 days/)
    expect(rows[1]).toMatch(/Name r11.*limit of 10/)
    expect(rows[2]).toMatch(/Name r10.*limit of 10/)
  })

  it('asks in Czech too', async () => {
    await openPage([await seed('open', 1, 1), await seed('stale', 60, 45, 7)], 'open', 'cz')
    await click(/^Vyčistit/)
    expect(dialog()?.textContent).toContain('Fotek: 7')
    expect(dialog()?.textContent).not.toMatch(/competition\.|\{\{/)
  })
})

describe('LandingStorage.deleteCompetition', () => {
  it('keeps the entry while files remain, drops it once the folder is gone', async () => {
    mock.root.files.set(INDEX_FILE, {
      competitions: [await seed('stuck', 1, 1, 2)], activeCompetitionId: 'stuck', version: 1,
    })
    mock.storage.clearDirectory = async () => {}
    const { LandingStorage } = await import('../services/landingStorage')
    const storage = new LandingStorage()
    await expect(storage.deleteCompetition('stuck')).rejects.toThrow(/stuck/)
    expect(storedIds()).toEqual(['stuck'])

    mock.root.children.get('competitions')!.children.delete('stuck')
    await storage.deleteCompetition('stuck')
    expect(storedIds()).toEqual([])
  })
})
