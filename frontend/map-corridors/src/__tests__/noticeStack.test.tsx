// 2026-12-31: on a phone the notice about the airspace and the one about the base map covered
// each other, and the banners above the map left nothing of it.

import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MapBanners } from '../components/MapBanners'
import { createNoticeBoard, type Notice } from '../components/notices'
import { I18nProvider } from '../contexts/I18nContext'
import { MapNotices } from '../drawing/MapNotice'

/** Tells the map how high it is, as a browser would. */
let resize: () => void
/** Give the parent of the notices this height. */
const setHeight = (px: number) => {
  Object.defineProperty(screen.getByTestId('room'), 'clientHeight', { configurable: true, value: px })
  act(() => resize())
}
const notice = (id: string, severity: Notice['severity'], extra: Partial<Notice> = {}): Notice => ({ id, severity, text: `short ${id}`, node: <p>whole {id}</p>, ...extra })
const BASE = notice('base', 'warning'), AIRSPACE = notice('airspace', 'error')

beforeEach(() => {
  localStorage.setItem('app-locale', 'cz')
  vi.stubGlobal('ResizeObserver', class { constructor(callback: () => void) { resize = callback } observe() {} disconnect() {} })
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

const openMap = (notices: readonly Notice[], board = createNoticeBoard()) => {
  const view = (shown: readonly Notice[]) => <I18nProvider><div data-testid="room"><MapNotices notices={shown} board={board} /></div></I18nProvider>
  const { rerender } = render(view(notices))
  return { board, show: (shown: readonly Notice[]) => rerender(view(shown)) }
}

describe('the notices of a map', () => {
  it('are all in one stack, also those from deep inside the map', () => {
    const { board } = openMap([BASE])
    act(() => board.put('airspace', AIRSPACE))
    setHeight(700)
    expect(screen.getByText('whole airspace').parentElement).toBe(screen.getByText('whole base').parentElement)
    expect(screen.queryByRole('button')).toBeNull()
    act(() => board.put('airspace', null))
    expect(screen.queryByText('whole airspace')).toBeNull()
  })

  it('are one line on a low map, the worst first, and all of them on demand', () => {
    const { show } = openMap([BASE, AIRSPACE])
    setHeight(200)
    expect(screen.getByText('short airspace')).toBeVisible()
    expect(screen.queryByText(/base|whole/)).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Zobrazit (2)' }))
    expect(screen.getByText('whole airspace')).toBeVisible()
    expect(screen.getByText('whole base')).toBeVisible()
    fireEvent.click(screen.getByRole('button', { name: 'Skrýt' }))
    expect(screen.queryByText('whole base')).toBeNull()
    // Opened, then all over: the next one begins folded.
    fireEvent.click(screen.getByRole('button', { name: 'Zobrazit (2)' }))
    show([])
    show([BASE])
    expect(screen.getByText('short base')).toBeVisible()
    expect(screen.getByRole('button', { name: 'Zobrazit' })).toHaveAttribute('aria-expanded', 'false')
  })

  it('show a wait before anything else, and whole when it is alone', () => {
    const wait = notice('wait', 'info', { isWait: true })
    const { show } = openMap([AIRSPACE, wait])
    setHeight(200)
    expect(screen.getByText('short wait')).toBeVisible()
    show([wait])
    expect(screen.getByText('whole wait')).toBeVisible()
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('the banners above the map', () => {
  const onToggle = vi.fn()
  const banners = (
    <I18nProvider>
      <MapBanners
        loading={null} notice={null} onCloseNotice={() => {}} warnings={[{ key: 'wrongLegs' }]} onCloseWarnings={() => {}}
        undo={{ kind: 'back', outside: { photos: 2, signs: 1, isShown: false, onToggle }, onTakeBack: async () => {}, onClose: () => {} }} draft={{ kind: 'change', disabled: false, onContinue: () => {}, onDiscard: () => {} }}
      />
    </I18nProvider>
  )
  it('are all there in a high window', () => {
    render(banners)
    expect(screen.getByTestId('course-undo')).toHaveTextContent('2 fotky jsou mimo koridor. 1 znak je mimo koridor.')
    for (const id of ['course-warnings', 'course-undo', 'course-draft']) expect(screen.getByTestId(id)).toBeVisible()
  })
  it('are one line in a low window', () => {
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: media.includes('max-height'), media, addEventListener() {}, removeEventListener() {} }))
    render(banners)
    expect(screen.queryByTestId('course-undo')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Zobrazit (3)' }))
    for (const id of ['course-warnings', 'course-undo', 'course-draft']) expect(screen.getByTestId(id)).toBeVisible()
    // Opened they lie over the map, where the photos are to be seen now.
    fireEvent.click(screen.getByRole('button', { name: 'Zobrazit na mapě' }))
    expect(onToggle).toHaveBeenCalledTimes(1)
    expect(screen.queryByTestId('course-undo')).toBeNull()
  })
})
