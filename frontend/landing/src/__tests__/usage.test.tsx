/**
 * What the start page reports about its use. The real page runs over the real
 * storage code with an in-memory file system, so an event that is reported
 * although its action failed would show here.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'

const NAME = 'Tajná soutěž 2026'
const send = vi.fn()
const page = window as unknown as { _t?: { send: typeof send } }

/** Loaded anew for each test: the page's storage object lives as long as the page. */
let App: typeof import('../App').default
let BrowserSupportGate: typeof import('../components/BrowserSupportGate').BrowserSupportGate
let I18nProvider: typeof import('../contexts/I18nContext').I18nProvider
let uninstall: () => void
let container: HTMLElement
let root: Root

/** A whole page is loaded here, which takes over a second on a busy machine. */
const waitFor = <T,>(check: () => Promise<T>) => vi.waitFor(check, { timeout: 15_000 })

/** Render and wait until the page contains `text`. */
async function open(node: React.ReactNode, text: RegExp) {
  await act(async () => { root.render(<I18nProvider>{node}</I18nProvider>) })
  await waitFor(async () => {
    await act(async () => {})
    expect(document.body.textContent).toMatch(text)
  })
}
const click = async (name: RegExp) => {
  const target = [...document.querySelectorAll('button')].find((b) => name.test(b.textContent ?? ''))
  expect(target, `button ${name}`).toBeDefined()
  await act(async () => { target!.click() })
}
/** Wait for the event, then return its data. */
const reported = (event: string) =>
  waitFor(async () => {
    await act(async () => {})
    const call = send.mock.calls.find(([name]) => name === event)
    expect(call, event).toBeDefined()
    return call![1]
  })

// The first import of Material UI takes seconds on a busy machine.
beforeAll(async () => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
  await import('../App')
}, 60_000)
beforeEach(async () => {
  vi.resetModules()
  ;[{ default: App }, { BrowserSupportGate }, { I18nProvider }] = await Promise.all([
    import('../App'), import('../components/BrowserSupportGate'), import('../contexts/I18nContext'),
  ])
  send.mockClear()
  page._t = { send }
  uninstall = installOpfs(async () => opfs)
  opfs = new MemoryDirectory()
  container = document.body.appendChild(document.createElement('div'))
  root = createRoot(container)
})
let opfs: MemoryDirectory

afterEach(async () => {
  await act(async () => root.unmount())
  container.remove()
  uninstall()
  delete page._t
})

/** Type into the name field the way React notices. */
const typeName = async (value: string) => {
  const input = document.querySelector<HTMLInputElement>('form input')!
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}
const FIRST_VISIT = /Začít umístěním fotek|Start with photo placement/

describe('the start page', { timeout: 60_000 }, () => {
  it('reports a new competition by the number of them, never by its name', async () => {
    await open(<App />, FIRST_VISIT)
    await typeName(NAME)
    await click(FIRST_VISIT)
    expect(await reported('competition_created')).toEqual({ total: '1' })
    expect(await reported('app_opened')).toEqual({ app: 'map_corridors', discipline: 'rally' })

    // The browser brings the page back: the competition is there, ready to change.
    await act(async () => { window.dispatchEvent(Object.assign(new Event('pageshow'), { persisted: true })) })
    await waitFor(async () => {
      await act(async () => {})
      expect(container.querySelector('h1')?.textContent).toBe(NAME)
    })
    await click(/^Přesné létání$/)
    expect(await reported('discipline_changed')).toEqual({ discipline: 'precision' })
    expect(JSON.stringify(send.mock.calls)).not.toMatch(/Tajná|comp-/)
  })
  it('reports the language switched in the shared bar', async () => {
    await open(<App />, FIRST_VISIT)
    await act(async () => { container.querySelector<HTMLElement>('[data-testid="language"]')!.click() })
    expect(await reported('language_changed')).toEqual({ language: expect.stringMatching(/^(cz|en)$/) })
    localStorage.clear()
  })
})

// The start page tells the visitor about the measuring (decision of 2026-12-24),
// also when it only says that the browser is not supported.
describe('the footer', { timeout: 60_000 }, () => {
  it('names what is measured and what never is, and can be closed', async () => {
    await open(<App />, FIRST_VISIT)
    expect(container.querySelector('footer')!.textContent).toMatch(/bez cookies|without cookies/)
    await click(/^Co měříme$|^What we measure$/)
    const facts = [...document.querySelectorAll('[role="dialog"] li')].map((li) => li.textContent)
    expect(facts).toHaveLength(6)
    // A missing text would show its key instead.
    expect(facts.join()).not.toContain('measuring.')
    expect(facts.join()).toContain('Global Privacy Control')
    await click(/^Zavřít$|^Close$/)
    await waitFor(async () => {
      await act(async () => {})
      expect(document.querySelector('[role="dialog"]')).toBeNull()
    })
  })
  it('is there for an unsupported browser too', async () => {
    uninstall()
    uninstall = () => {}
    await open(<App />, /neumí ukládat soutěže|cannot store competitions/)
    expect(container.querySelector('footer')).not.toBeNull()
  })
})

it('a browser without the needed storage is reported once', async () => {
  uninstall()
  await open(<BrowserSupportGate><p>app</p></BrowserSupportGate>, /./)
  uninstall = () => {}
  expect(send.mock.calls).toEqual([['browser_unsupported', undefined]])
})
