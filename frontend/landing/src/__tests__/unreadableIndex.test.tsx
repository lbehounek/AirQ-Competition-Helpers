/**
 * Regression suite for STO-N02, SEC-N01, ARC-N02, PAR-MC-N03 and PAR-PH-N10
 * (2026-12-23): opening the start page over an index it could not read replaced
 * it with an empty one, so every competition disappeared from the page.
 *
 * The real page runs over the real storage code; only the browser's file system
 * is replaced, by an in-memory one that fails the way the browser does.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  MemoryDirectory,
  installOpfs,
} from '../../../shared-storage/__tests__/support/inMemoryOpfs'
import cs from '../locales/cs.json'
import en from '../locales/en.json'

const INDEX = 'competitions-index.json'
const ID = 'comp-1790000000000-aaaaaa'

let opfs: MemoryDirectory
/** Set to make the browser refuse access to its storage altogether. */
let storageError: Error | null
let uninstall: () => void
let container: HTMLElement
let root: Root | null

const index = (over: object = {}) =>
  JSON.stringify({
    competitions: [
      {
        id: ID,
        name: 'Plzeň 2026',
        discipline: 'precision',
        createdAt: '2026-12-01T08:00:00.000Z',
        lastModified: '2026-12-01T08:00:00.000Z',
        photoCount: 0,
        isActive: true,
      },
    ],
    activeCompetitionId: ID,
    version: 1,
    ...over,
  })

/** Mount the page with a fresh module graph, i.e. as after a browser reload. */
async function openPage() {
  vi.resetModules()
  const [{ default: App }, { I18nProvider }] = await Promise.all([
    import('../App'),
    import('../contexts/I18nContext'),
  ])
  root = createRoot(container)
  await act(async () => {
    root!.render(
      <I18nProvider>
        <App />
      </I18nProvider>,
    )
  })
}

const closePage = async () => {
  await act(async () => root?.unmount())
  root = null
}

// Below the bar only: the bar repeats the name and the discipline.
const button = (name: string) =>
  [...container.querySelectorAll<HTMLButtonElement>('main button')].find((b) => b.textContent?.includes(name))

/**
 * Wait until the page contains the text; fails with what it shows instead. Each
 * attempt has its own `act`, because React paints only when an `act` ends.
 */
const waitForText = (text: string) =>
  vi.waitFor(
    async () => {
      await act(async () => {})
      expect(container.textContent).toContain(text)
    },
    { timeout: 15_000 },
  )

// The first import of Material UI takes seconds on a busy machine; pay for it here
// rather than out of the first test's time limit.
beforeAll(async () => {
  await import('../App')
}, 60_000)

beforeEach(async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.spyOn(console, 'error').mockImplementation(() => {})
  localStorage.clear()
  opfs = new MemoryDirectory()
  storageError = null
  uninstall = installOpfs(async () => {
    if (storageError) throw storageError
    return opfs
  })
  await opfs.putText(
    `competitions/${ID}/session.json`,
    JSON.stringify({ competition_name: 'Plzeň 2026', updatedAt: '2026-12-01T08:00:00.000Z' }),
  )
  container = document.body.appendChild(document.createElement('div'))
})

afterEach(async () => {
  await closePage()
  container.remove()
  uninstall()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('start page over an unreadable list of competitions', { timeout: 60_000 }, () => {
  it('shows an error with a retry, changes nothing, and recovers on retry', async () => {
    const file = await opfs.putText(INDEX, index())
    file.readError = new DOMException('locked', 'NotReadableError')

    await openPage()
    await waitForText(cs.competition.loadFailed)

    expect(await opfs.text(INDEX)).toBe(index())
    // "No competitions, create one" would invite the user to start over.
    expect(container.querySelector('form')).toBeNull()
    expect(button(cs.competition.new)).toBeUndefined()

    file.readError = null
    await act(async () => button(cs.competition.retry)!.click())
    await waitForText('Plzeň 2026')
    expect(container.textContent).not.toContain(cs.competition.loadFailed)
  })

  it('shows the same error when the browser refuses storage, not "unsupported browser"', async () => {
    await opfs.putText(INDEX, index())
    storageError = new DOMException('denied', 'SecurityError')

    await openPage()
    await waitForText(cs.competition.loadFailed)
    expect(container.textContent).not.toContain(cs.app.browserUnsupported.title)

    storageError = null
    await act(async () => button(cs.competition.retry)!.click())
    await waitForText('Plzeň 2026')
  })

  it('rebuilds a damaged list, says so once, and asks to check the discipline', async () => {
    await opfs.putText(INDEX, index().slice(0, 40))

    await openPage()
    await waitForText('Seznam soutěží byl poškozený')
    expect(container.textContent).toContain('Počet nalezených soutěží: 1.')
    expect(container.textContent).toContain('zkontrolujte ji: Plzeň 2026')
    expect(container.querySelector('h1')?.textContent).toBe('Plzeň 2026')

    await closePage()
    await openPage()
    await waitForText('Plzeň 2026')
    expect(container.textContent).not.toContain('Seznam soutěží byl poškozený')
  })

  it('keeps the discipline when the list was healthy at the previous visit', async () => {
    await opfs.putText(INDEX, index())
    await openPage()
    await waitForText('Plzeň 2026')
    await closePage()

    await opfs.putText(INDEX, '')
    await openPage()
    await waitForText('Seznam soutěží byl poškozený')
    expect(container.textContent).not.toContain('neznáme disciplínu')
    expect(button('Precision')!.getAttribute('aria-pressed')).toBe('true')
  })

  it('reports a change that could not be stored and leaves the list alone', async () => {
    const file = await opfs.putText(INDEX, index())
    await openPage()
    await waitForText('Plzeň 2026')

    file.readError = new DOMException('locked', 'NotReadableError')
    await act(async () => button('Rally')!.click())
    await waitForText('Změnu se nepodařilo uložit')
    expect(await opfs.text(INDEX)).toBe(index())
  })

  it('creates nothing on disk when the list cannot be read', async () => {
    const file = await opfs.putText(INDEX, index())
    vi.resetModules()
    const { LandingStorage } = await import('../services/landingStorage')
    const storage = new LandingStorage()
    file.readError = new DOMException('locked', 'NotReadableError')

    await expect(storage.createCompetition('Nová')).rejects.toMatchObject({
      name: 'CompetitionsIndexUnavailableError',
    })
    const competitions = await opfs.getDirectoryHandle('competitions')
    expect([...competitions.children.keys()]).toEqual([ID])
  })
})

it('has every text in both languages', () => {
  const keys = (texts: object, path = ''): string[] =>
    Object.entries(texts).flatMap(([k, v]) => (typeof v === 'object' ? keys(v, `${path}${k}.`) : [path + k]))
  expect(keys(cs).sort()).toEqual(keys(en).sort())
})
