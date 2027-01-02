/**
 * The start page for a competition of ultralights by the rules of LAA ČR: the third
 * discipline, and the class under it. One competition has one class, B and C preselected
 * (the owner, 2027-01-02). The real page runs on the real storage code.
 */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs'

// The discipline is offered here whatever the switch of the release says. The page knows the
// disciplines only through this package.
vi.mock('@airq/competitions', async (original) => {
  const real = await original<typeof import('@airq/competitions')>()
  return { ...real, OFFERED_DISCIPLINES: real.VALID_DISCIPLINES }
})

const NOW = 'comp-1790000000000-aaaaaa'
const OLD = 'comp-1780000000000-bbbbbb'
let opfs: MemoryDirectory
let uninstall: () => void
let container: HTMLElement
let root: Root

const competition = (id: string, name: string, more: object = {}) => ({
  id, name, discipline: 'rally', createdAt: new Date().toISOString(), lastModified: new Date().toISOString(), photoCount: 0, isActive: id === NOW, ...more,
})
const putIndex = (competitions: object[], active: string | null) =>
  opfs.putText('competitions-index.json', JSON.stringify({ competitions, activeCompetitionId: active, version: 1 }))
const stored = async () => JSON.parse((await opfs.text('competitions-index.json'))!)

const until = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check() }, { timeout: 15_000 })
const openPage = async () => {
  vi.resetModules()
  const [{ default: App }, { I18nProvider }] = await Promise.all([import('../App'), import('../contexts/I18nContext')])
  await act(async () => root.render(<I18nProvider><App /></I18nProvider>))
  await until(() => expect(container.querySelector('main [role="status"]')).toBeNull())
}
const find = (selector: string) => container.querySelector<HTMLElement>(selector)!
const button = (text: string) => [...document.querySelectorAll('button')].find((b) => b.textContent?.trim() === text)!
const pressed = (scope: string) => [...container.querySelectorAll(`${scope} [aria-pressed="true"]`)].map((b) => b.textContent?.trim())
const click = (el: HTMLElement) => act(async () => el.click())
const type = (selector: string, value: string) => act(async () => {
  const input = container.querySelector<HTMLInputElement>(selector)!
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, value)
  input.dispatchEvent(new Event('input', { bubbles: true }))
})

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

describe('start page, ultralights', { timeout: 60_000 }, () => {
  it('offers the third discipline, and the class only with it, B and C preselected', async () => {
    await openPage()
    expect(pressed('form')).toEqual(['Rally'])
    // A rally and precision flying have no class.
    expect(find('[data-testid="ul-class"]')).toBeNull()
    await click(button('Ultralehké létání (UL)'))
    expect(pressed('form')).toEqual(['Ultralehké létání (UL)', 'B, C'])
    expect(find('[data-testid="ul-class"]').textContent).toContain('Třídy B a C mají stejná pravidla.')
    await type('form input', 'Pohár UL')
    await click(button('Začít tratí'))
    await vi.waitFor(async () => expect((await stored()).competitions).toMatchObject([{ name: 'Pohár UL', discipline: 'ul', ulClass: 'B' }]))
  })

  it('founds a competition of class A when that is chosen', async () => {
    await openPage()
    await click(button('Ultralehké létání (UL)'))
    await click(button('A'))
    await type('form input', 'Pohár UL A')
    await click(button('Začít tratí'))
    await vi.waitFor(async () => expect((await stored()).competitions).toMatchObject([{ discipline: 'ul', ulClass: 'A' }]))
  })

  it('stores no class with a rally, even when one was looked at before', async () => {
    await openPage()
    await click(button('Ultralehké létání (UL)'))
    await click(button('A'))
    await click(button('Rally'))
    await type('form input', 'Jarní rally')
    await click(button('Začít tratí'))
    await vi.waitFor(async () => expect((await stored()).competitions).toHaveLength(1))
    expect((await stored()).competitions[0]).not.toHaveProperty('ulClass')
  })

  it('shows the class beside the discipline in the header, the top bar and the list, and changes it in the header', async () => {
    await putIndex([
      competition(NOW, 'Pohár UL', { discipline: 'ul', ulClass: 'B' }),
      competition(OLD, 'Pohár UL', { discipline: 'ul', ulClass: 'A' }),
      competition('comp-1770000000000-cccccc', 'Loňská rally'),
    ], NOW)
    await openPage()
    expect(pressed('main')).toEqual(['Ultralehké létání (UL)', 'B, C'])
    expect(find('[data-step="home"]').textContent).toContain('UL · B, C')
    await click(button('Starší soutěže (2)'))
    // Two competitions of one name and one day differ in nothing else.
    expect(find(`[data-competition="${OLD}"]`).textContent).toContain('UL · A')
    // The row of a rally is what it was: no discipline in it.
    expect(find('[data-competition="comp-1770000000000-cccccc"]').textContent).not.toMatch(/Rally|UL/)

    await click(button('A'))
    await vi.waitFor(async () => expect((await stored()).competitions[0]).toMatchObject({ discipline: 'ul', ulClass: 'A' }))
    await until(() => expect(find('[data-step="home"]').textContent).toContain('UL · A'))
    expect(pressed('main')).toEqual(['Ultralehké létání (UL)', 'A'])
  })

  it('takes the class B, C for a competition of ultralights stored without one', async () => {
    await putIndex([competition(NOW, 'Pohár UL', { discipline: 'ul' })], NOW)
    await openPage()
    expect(pressed('main')).toEqual(['Ultralehké létání (UL)', 'B, C'])
    expect(find('[data-step="home"]').textContent).toContain('UL · B, C')
  })
})
