// What the photo list says about the split into sets (LMC-N02, 2026-12-29). The
// texts come from the real locale files: the message must never suggest that a
// photo does not show its point, because finding that out is the crew's task.

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { DirectoryHandle, StorageInterface } from '@airq/shared-storage'
import type { PhotoMarker } from '@airq/shared-route-core'
import cs from '../locales/cs.json'
import en from '../locales/en.json'

const lang = vi.hoisted(() => ({ texts: {} as unknown }))
vi.mock('../contexts/I18nContext', () => ({
  useI18n: () => ({
    t: (key: string, params: Record<string, string | number> = {}) =>
      Object.entries(params).reduce(
        (text, [name, value]) => text.replaceAll(`{{${name}}}`, String(value)),
        String(key.split('.').reduce<unknown>((o, k) => (o as Record<string, unknown> | undefined)?.[k], lang.texts) ?? key),
      ),
  }),
}))
vi.mock('../components/usePhotoThumbUrl', () => ({ usePhotoThumbUrl: () => ({ url: null, state: 'missing' }) }))

import { PhotoListPanel } from '../components/PhotoListPanel'

const turning = (name: string, lng: number): PhotoMarker =>
  ({ id: name, photoId: `pm-${name}`, name, lng, lat: 50, flag: 'pick-turning' })
const ROUTE = ['SP', 'TP 1', 'TP 2', 'FP'].map((name, i) => ({ name, coord: [14 + i / 10, 50] as [number, number] }))
// Every photo was taken at the other end of the course than its point.
const NAMED = [turning('fp.JPG', 14), turning('sp.JPG', 14.3), turning('tp1.JPG', 14.3), turning('tp2.JPG', 14)]
const UNNAMED = [turning('DSC_0001.JPG', 14), turning('DSC_0002.JPG', 14.3)]

/** Render the list in one language; returns the visible text from top to bottom. */
function show(markers: PhotoMarker[], breakName: string | null, texts: unknown = cs): string {
  lang.texts = texts
  const { container } = render(
    <PhotoListPanel
      markers={markers} noGpsPhotos={[]} storage={{} as StorageInterface} photosDir={{} as DirectoryHandle}
      onMarkerClick={vi.fn()} onPhotoDelete={vi.fn()} onPhotoRename={vi.fn()} onSetBreakChange={vi.fn()} routeWaypoints={ROUTE} setBreakWaypointName={breakName}
    />,
  )
  return container.textContent ?? ''
}
/** Order in which the given strings appear in `text`. */
const orderIn = (text: string, parts: string[]) => [...parts].sort((a, b) => text.lastIndexOf(a) - text.lastIndexOf(b))

afterEach(cleanup)

describe('PhotoListPanel — split into sets', () => {
  it('tells how many turning-point photos have to be sorted in the editor', () => {
    for (const texts of [cs, en]) {
      show([...NAMED, ...UNNAMED], 'TP 2', texts)
      const notice = screen.getByTestId('turning-photos-to-sort')
      expect(notice).toHaveTextContent(': 2.')
      expect(notice).toHaveTextContent('TP 2')
      expect(notice.querySelector('svg')).not.toBeNull()
      cleanup()
    }
  })

  // Review, 2026-12-29: the message promised that renamed photos "are sorted for
  // you". Only the set was right; the editor adds a moved photo at the end and
  // labels go by position, so a photo renamed to TP4 was printed as FP.
  it('says that renaming chooses only the sheet and the order has to be checked', () => {
    show(UNNAMED, 'TP 2', cs)
    const notice = () => screen.getByTestId('turning-photos-to-sort')
    expect(notice()).toHaveTextContent('určí jen list')
    expect(notice()).toHaveTextContent('Pořadí na listu pak zkontrolujte v editoru')
    cleanup()
    show(UNNAMED, 'TP 2', en)
    expect(notice()).toHaveTextContent('only chooses the sheet')
    expect(notice()).toHaveTextContent('check the order on the sheet in the editor')
  })

  it('says nothing when every name says its point, or when there is no split', () => {
    show(NAMED, 'TP 2')
    expect(screen.queryByTestId('turning-photos-to-sort')).toBeNull()
    cleanup()
    show([...NAMED, ...UNNAMED], null)
    expect(screen.queryByTestId('turning-photos-to-sort')).toBeNull()
  })

  it('shows the same split as the editor gets, and the undecided photos apart', () => {
    const text = show([...NAMED, ...UNNAMED], 'TP 2')
    // lastIndexOf: "List 2" also stands in the label of the selector above.
    const parts = ['sp.JPG', 'tp1.JPG', cs.photo.list.setBreakDivider, 'fp.JPG', 'tp2.JPG', cs.photo.list.setBreakToSort, 'DSC_0001.JPG', 'DSC_0002.JPG']
    expect(orderIn(text, [...parts].reverse())).toEqual(parts)
  })

  it('keeps the order by file name when there is no split', () => {
    const text = show([...NAMED, ...UNNAMED], null)
    const parts = ['DSC_0001.JPG', 'DSC_0002.JPG', 'fp.JPG', 'sp.JPG', 'tp1.JPG', 'tp2.JPG']
    expect(orderIn(text, [...parts].reverse())).toEqual(parts)
    expect(text).not.toContain(cs.photo.list.setBreakToSort)
  })
})
