// 2026-12-31: on a phone the list and the photos without GPS were two windows over a small map.

import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NoGpsPhoto, PhotoMarker } from '@airq/shared-route-core'
import { PhotoListPanel } from '../components/PhotoListPanel'
import { PhotoSheet } from '../components/PhotoSheet'
import { useSheet } from '../components/sheet/useSheet'
import { I18nProvider } from '../contexts/I18nContext'
import { fillRoom } from '../map/fillRoom'

const markers = [{ id: 'm1', lng: 15, lat: 49, name: 'kostel1.jpg', photoId: 'm1' }] as unknown as PhotoMarker[]
const waiting = (...names: string[]) => names.map((filename) => ({ photoId: filename, filename })) as unknown as NoGpsPhoto[]

function Phone({ noGps, onPlace }: { noGps: NoGpsPhoto[]; onPlace: (id: string) => void }) {
  const sheet = useSheet()
  return (
    <I18nProvider>
      <PhotoSheet sheet={sheet} total={markers.length + noGps.length} noGps={noGps.length}>
        <PhotoListPanel
          markers={markers} noGpsPhotos={noGps} storage={null} photosDir={null} isInSheet isOpen={!sheet.isFolded}
          onMarkerClick={() => {}} onPhotoDelete={() => {}} onPhotoRename={() => {}} onNoGpsPhotoClick={onPlace}
        />
      </PhotoSheet>
    </I18nProvider>
  )
}
const handle = () => screen.getByTestId('sheet-handle')

beforeEach(() => { localStorage.clear(); localStorage.setItem('app-locale', 'cz') })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

describe('the photo list of a phone', () => {
  it('folded is one line with the photos and those without a place', () => {
    render(<Phone noGps={waiting('bez1.jpg', 'bez2.jpg')} onPlace={() => {}} />)
    expect(handle()).toHaveTextContent('Fotky 32 bez GPS')
    expect(handle()).toHaveAttribute('aria-expanded', 'false')
    expect(screen.queryByText('kostel1.jpg')).toBeNull()
  })

  it('has the photos without GPS first, and a tap on one starts placing it', () => {
    const onPlace = vi.fn()
    render(<Phone noGps={waiting('bez1.jpg')} onPlace={onPlace} />)
    fireEvent.click(handle())
    expect(handle()).toHaveAttribute('aria-expanded', 'true')
    const before = screen.getByText('bez1.jpg').compareDocumentPosition(screen.getByText('kostel1.jpg'))
    expect(before & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    fireEvent.click(screen.getByText('bez1.jpg'))
    expect(onPlace).toHaveBeenCalledWith('bez1.jpg')
  })

  it('says nothing about GPS when all photos are on the map', () => {
    render(<Phone noGps={[]} onPlace={() => {}} />)
    expect(handle()).toHaveTextContent(/^Fotky 1$/)
  })
})

// 2027-01-01: a turned phone made the list anew. A half-written name was lost with its window, and what was selected and folded too.
describe('a phone that is turned', () => {
  const onRename = vi.fn()
  /** Upright the list is a sheet, here folded or not; held sideways it stands beside the map. */
  function Turned({ isUpright, isFolded = false }: { isUpright: boolean; isFolded?: boolean }) {
    const sheet = useSheet()
    return (
      <I18nProvider>
        <PhotoSheet sheet={isUpright ? sheet : null} total={3} noGps={1}>
          <PhotoListPanel
            markers={[...markers, { ...markers[0], id: 'm2', photoId: 'm2', name: 'kostel2.jpg' }]} noGpsPhotos={waiting('bez1.jpg')} storage={null} photosDir={null}
            isInSheet={isUpright} isOpen={!isFolded} onMarkerClick={() => {}} onPhotoDelete={() => {}} onPhotoRename={onRename} onCompareVariants={() => {}}
          />
        </PhotoSheet>
      </I18nProvider>
    )
  }
  beforeEach(() => vi.stubGlobal('matchMedia', (media: string) => ({ matches: media === '(pointer: coarse)', media, addEventListener() {}, removeEventListener() {} })))
  afterEach(() => { vi.unstubAllGlobals() })

  it('keeps the same list with what is selected and folded in it', () => {
    const { rerender } = render(<Turned isUpright />)
    const group = screen.getByRole('button', { name: /^Bez GPS/ }), row = screen.getByText('kostel1.jpg')
    fireEvent.click(row, { ctrlKey: true })
    fireEvent.click(group)
    expect(row.closest('.Mui-selected')).not.toBeNull()
    for (const isUpright of [false, true]) {
      rerender(<Turned isUpright={isUpright} />)
      expect(screen.getByText('kostel1.jpg')).toBe(row)
      expect(row.closest('.Mui-selected')).not.toBeNull()
      expect(group).toHaveAttribute('aria-expanded', 'false')
    }
  })

  it('keeps the name that is being written, also when the list is folded after it', () => {
    const { rerender } = render(<Turned isUpright={false} />)
    fireEvent.click(screen.getByRole('button', { name: 'Další možnosti: bez1.jpg' }))
    fireEvent.click(screen.getByRole('menuitem', { name: 'Přejmenovat' }))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Kostel v Kot' } })
    rerender(<Turned isUpright isFolded />)
    expect(screen.getByRole('textbox')).toHaveValue('Kostel v Kot')
    rerender(<Turned isUpright={false} isFolded />)
    expect(screen.getByRole('textbox')).toHaveValue('Kostel v Kot')
    fireEvent.click(screen.getByRole('button', { name: 'Uložit' }))
    expect(onRename).toHaveBeenCalledWith('bez1.jpg', 'Kostel v Kot')
    expect(screen.queryByRole('textbox')).toBeNull()
  })
})

// 2027-01-01: the map had its old, lower canvas for a moment, and a tap under it was lost.
it('tells the map about its room before anything else can happen, and only when it changes', () => {
  const onRoom = vi.fn()
  const { result, rerender } = renderHook(() => useSheet({ onRoom }))
  onRoom.mockClear()
  act(() => result.current.setHeight('half'))
  expect(onRoom).toHaveBeenCalledTimes(1)
  // Under a higher sheet and during a pull the map stays as it is.
  act(() => result.current.setHeight('full'))
  rerender()
  expect(onRoom).toHaveBeenCalledTimes(1)
  act(() => result.current.setHeight('summary'))
  expect(onRoom).toHaveBeenCalledTimes(2)
})

it('gives the map the size of its room, and leaves alone one that has it', () => {
  const map = (height: number) => ({ getContainer: () => ({ clientWidth: 390, clientHeight: 600 }) as HTMLElement, getCanvas: () => ({ clientWidth: 390, clientHeight: height }) as HTMLElement, resize: vi.fn() })
  const old = map(300), same = map(600)
  fillRoom(old)
  fillRoom(same)
  expect(old.resize).toHaveBeenCalledTimes(1)
  expect(same.resize).not.toHaveBeenCalled()
})

// A phone held sideways has the same list beside the map, without the sheet.
describe('the photo list beside the map of a phone', () => {
  const beside = (isPhone: boolean) => {
    vi.stubGlobal('matchMedia', (media: string) => ({ matches: isPhone, media, addEventListener() {}, removeEventListener() {} }))
    render(<I18nProvider><PhotoListPanel
      markers={markers} noGpsPhotos={waiting('bez1.jpg')} storage={null} photosDir={null}
      onMarkerClick={() => {}} onPhotoDelete={() => {}} onPhotoRename={() => {}} onNoGpsPhotoClick={() => {}}
    /></I18nProvider>)
    return Boolean(screen.getByText('bez1.jpg').compareDocumentPosition(screen.getByText('kostel1.jpg')) & Node.DOCUMENT_POSITION_FOLLOWING)
  }
  afterEach(() => { vi.unstubAllGlobals() })

  it('says how many photos have no GPS and has them first', () => {
    expect(beside(true)).toBe(true)
    expect(document.querySelector('[data-tour="nogps"]')).toHaveTextContent('1 bez GPS')
  })

  it('stays as it was on a computer, where they have their window', () => {
    expect(beside(false)).toBe(false)
    expect(document.querySelector('[data-tour="nogps"]')).toBeNull()
  })
})
