/**
 * What the start page reports about its use. The real page runs over the real
 * storage code with an in-memory file system, so an event that is reported
 * although its action failed would show here.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'
import App from '../App'
import { BrowserSupportGate } from '../components/BrowserSupportGate'
import { I18nProvider } from '../contexts/I18nContext'

const NAME = 'Tajná soutěž 2026'
const send = vi.fn()
const page = window as unknown as { _t?: { send: typeof send } }

let uninstall: () => void
let container: HTMLElement
let root: Root

/** Render and wait until the page contains `text`. */
async function open(node: React.ReactNode, text: RegExp) {
  await act(async () => { root.render(<I18nProvider>{node}</I18nProvider>) })
  await vi.waitFor(async () => {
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
  vi.waitFor(async () => {
    await act(async () => {})
    const call = send.mock.calls.find(([name]) => name === event)
    expect(call, event).toBeDefined()
    return call![1]
  })

beforeAll(() => {
  ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
})
beforeEach(() => {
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

describe('the start page', () => {
  it('reports a new competition by the number of them, never by its name', async () => {
    await open(<App />, /Nová soutěž|New Competition/)
    await click(/Nová soutěž|New Competition/)
    const input = document.querySelector<HTMLInputElement>('input[type="text"], input:not([type])')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, NAME)
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await click(/^Vytvořit$|^Create$/)
    expect(await reported('competition_created')).toEqual({ total: '1' })

    await vi.waitFor(async () => {
      await act(async () => {})
      expect(container.textContent).toContain(NAME)
    })
    await click(/Precision/)
    expect(await reported('discipline_changed')).toEqual({ discipline: 'precision' })
    expect(JSON.stringify(send.mock.calls)).not.toMatch(/Tajná|comp-/)
  })
})

// The visitor is told about the measuring wherever a visit is measured (decision of
// 2026-12-24), which includes the page for an unsupported browser.
describe('the footer', () => {
  it('names what is measured and what never is, and can be closed', async () => {
    await open(<App />, /Nová soutěž|New Competition/)
    expect(container.querySelector('footer')!.textContent).toMatch(/bez cookies|without cookies/)
    await click(/^Co měříme$|^What we measure$/)
    const facts = [...document.querySelectorAll('[role="dialog"] li')].map((li) => li.textContent)
    expect(facts).toHaveLength(5)
    // A missing text would show its key instead.
    expect(facts.join()).not.toContain('measuring.')
    expect(facts.join()).toContain('Global Privacy Control')
    await click(/^Zavřít$|^Close$/)
    await vi.waitFor(async () => {
      await act(async () => {})
      expect(document.querySelector('[role="dialog"]')).toBeNull()
    })
  })
  it('is there for an unsupported browser too', async () => {
    uninstall()
    uninstall = () => {}
    await open(<App />, /Nepodporovaný prohlížeč|Unsupported browser/)
    expect(container.querySelector('footer')).not.toBeNull()
  })
})

it('a browser without the needed storage is reported once', async () => {
  uninstall()
  await open(<BrowserSupportGate><p>app</p></BrowserSupportGate>, /./)
  uninstall = () => {}
  expect(send.mock.calls).toEqual([['browser_unsupported', undefined]])
})
