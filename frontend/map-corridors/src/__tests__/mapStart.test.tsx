/**
 * The start of the page and a token changed while it runs (bug of 2026-12-29: the
 * map library depends on the Mapbox token, and it can only be chosen once).
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { setProviderToken } from '../config/mapProviders'
import { MapTokenNotice } from '../components/MapTokenNotice'
import { I18nProvider } from '../contexts/I18nContext'
import cs from '../locales/cs.json'

const prepareMap = vi.hoisted(() => vi.fn())
vi.mock('../config/prepareMap', () => ({ prepareMap }))
vi.mock('../App.tsx', () => ({ default: () => <div>the app</div> }))

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  delete window.electronAPI
})

describe('the start', () => {
  it('shows that it is loading and renders the app only once the library is chosen', async () => {
    document.body.innerHTML = '<div id="root"></div>'
    let chosen = () => {}
    prepareMap.mockReturnValue(new Promise<void>((resolve) => { chosen = resolve }))

    await act(async () => { await import('../main') })
    expect(screen.getByRole('status').textContent).toBe(cs.load.loading)
    expect(screen.queryByText('the app')).toBeNull()

    await act(async () => { chosen() })
    expect(screen.queryByText('the app')).not.toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
  })
})

describe('a Mapbox token changed in the Settings menu', () => {
  let saved: string
  let tellPage: () => void
  const stop = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    saved = ''
    setProviderToken('mapbox', null)
    vi.stubGlobal('location', { search: '', href: 'app://map-corridors/index.html' })
    window.electronAPI = {
      getConfig: async (key: string) => (key === 'mapboxToken' ? saved : undefined),
      onMapboxTokenSaved: (callback: () => void) => { tellPage = callback; return stop },
    } as unknown as typeof window.electronAPI
  })

  /** Save this token in the settings dialog. */
  const saveToken = (token: string) => act(async () => { saved = token; tellPage() })
  const notice = () => screen.queryByTestId('map-token-notice')
  /** Render the notice; it is there once the settings have answered with the language. */
  const show = async (onReload: () => Promise<boolean>, busy = false) => {
    const page = render(<I18nProvider><MapTokenNotice onReload={onReload} busy={busy} /></I18nProvider>)
    await act(async () => {})
    return page
  }

  // 2026-12-31: a reload stopped in the browser left the button waiting for ever.
  it('is announced, the page reloads on request, and a stopped reload can be tried again', async () => {
    let stayHere: (answer: boolean) => void = () => {}
    const onReload = vi.fn(() => new Promise<boolean>((resolve) => { stayHere = resolve }))
    await show(onReload)
    expect(notice()).toBeNull()

    await saveToken('pk.example')
    expect(notice()!.textContent).toContain(cs.mapToken.changed)
    expect(onReload).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: cs.mapToken.reload }))
    expect(onReload).toHaveBeenCalledTimes(1)
    expect((screen.getByRole('button', { name: cs.mapToken.reloading }) as HTMLButtonElement).disabled).toBe(true)

    await act(async () => { stayHere(false) })
    expect((screen.getByRole('button', { name: cs.mapToken.reload }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('is announced when the token is removed, and no longer when the old one is back', async () => {
    setProviderToken('mapbox', 'pk.old')
    await show(async () => true)
    await saveToken('')
    expect(notice()).not.toBeNull()
    await saveToken('pk.old')
    expect(notice()).toBeNull()
  })

  it('cannot cut off a running import', async () => {
    await show(async () => true, true)
    await saveToken('pk.example')
    expect((screen.getByRole('button', { name: cs.mapToken.reload }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('stops listening when the page goes away', async () => {
    const page = await show(async () => true)
    page.unmount()
    expect(stop).toHaveBeenCalledTimes(1)
  })
})
