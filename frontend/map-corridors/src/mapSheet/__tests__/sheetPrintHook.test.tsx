// The print of the sheet from the drawing (print/useSheetPrint.ts) and the one print that may
// run in the whole app (print/printRun.ts). Second review, 2027-01-02: closing the drawing in
// the middle of a print did not stop it, the PDF came later by itself, and a print started
// elsewhere meanwhile was refused as a failure of the network.
import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { DisciplineConfig } from '@airq/shared-route-core'
import type { CourseDrawing } from '@airq/shared-route-network'
import { PrintCancelledError, PrintNetworkError } from '../../utils/printWait'
import { beginPrint, cancelPrint, endPrint } from '../print/printRun'
import { useSheetPrint } from '../print/useSheetPrint'
import { SLANY_SHEET } from './support/slany'

const made = vi.hoisted(() => ({ capture: vi.fn(), save: vi.fn(async () => true) }))
vi.mock('../../utils/mapCapture', async (real) => ({ ...(await real<typeof import('../../utils/mapCapture')>()), captureMapForPrint: made.capture }))
vi.mock('../print/printSheet', async (real) => ({ ...(await real<typeof import('../print/printSheet')>()), saveSheetPdf: made.save }))
vi.mock('../../contexts/I18nContext', () => ({ useI18n: () => ({ locale: 'cz', t: (key: string) => key }) }))

const DRAWING = { points: [], legs: [] } as unknown as CourseDrawing
const hook = () => renderHook(() => useSheetPrint({ sheet: SLANY_SHEET, drawing: DRAWING, corridors: {} as DisciplineConfig, styleId: 'esri-streets', competitionName: 'Slaný', folder: null }))
type How = { signal: AbortSignal; acceptsMissing: boolean }
const lastHow = () => made.capture.mock.lastCall![0] as How
/** A capture that waits until it is given up, as the real one does. */
const waiting = ({ signal }: How) => new Promise((_, reject) => { signal.addEventListener('abort', () => reject(new PrintCancelledError('given up'))) })
const picture = (missing = 0) => ({ blob: new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])]), warnings: [], isOtherMap: false, missing })

beforeEach(() => { made.capture.mockReset(); made.save.mockClear() })
afterEach(() => { cleanup(); cancelPrint() })

describe('the print of the sheet from the drawing', () => {
  it('is given up when the drawing is closed, and saves nothing afterwards', async () => {
    made.capture.mockImplementation(waiting)
    const { result, unmount } = hook()
    act(() => result.current.printing.onPrint())
    await waitFor(() => expect(result.current.printing.isBusy).toBe(true))
    expect(lastHow().signal.aborted).toBe(false)
    unmount()
    expect(lastHow().signal.aborted).toBe(true)
    await act(async () => { await Promise.resolve() })
    expect(made.save).not.toHaveBeenCalled()
    // And the next print, from anywhere, may begin.
    const next = beginPrint()
    expect(next).not.toBeNull()
    endPrint(next!)
  })

  it('saves nothing either when it was given up while the file was being made', async () => {
    let finish: (value: unknown) => void = () => {}
    made.capture.mockReturnValue(new Promise((resolve) => { finish = resolve }))
    const { result } = hook()
    act(() => result.current.printing.onPrint())
    await waitFor(() => expect(made.capture).toHaveBeenCalledOnce())
    act(() => cancelPrint())
    await act(async () => { finish(picture()) })
    await waitFor(() => expect(result.current.printing.isBusy).toBe(false))
    expect(made.save).not.toHaveBeenCalled()
    expect(result.current.note).toBeNull()
  })

  it('says nothing of a failure when the user gave it up', async () => {
    made.capture.mockImplementation(waiting)
    const { result } = hook()
    act(() => result.current.printing.onPrint())
    await waitFor(() => expect(result.current.printing.isBusy).toBe(true))
    act(() => cancelPrint())
    await waitFor(() => expect(result.current.printing.isBusy).toBe(false))
    expect(result.current.note).toBeNull()
  })

  it('does not begin while another print of a map runs, and is busy with it', async () => {
    const other = beginPrint()!
    const { result } = hook()
    expect(result.current.printing.isBusy).toBe(true)
    act(() => result.current.printing.onPrint())
    expect(made.capture).not.toHaveBeenCalled()
    act(() => endPrint(other))
    expect(result.current.printing.isBusy).toBe(false)
    // A print that is not its own is not given up when the drawing goes.
    const again = beginPrint()!
    cleanup()
    expect(again.aborted).toBe(false)
    endPrint(again)
  })

  it('offers to print without the squares that did not come, and does so only when asked', async () => {
    made.capture.mockRejectedValueOnce(new PrintNetworkError('some missing', 2)).mockResolvedValue(picture(2))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result } = hook()
    act(() => result.current.printing.onPrint())
    await waitFor(() => expect(result.current.note?.action).toBeDefined())
    expect(lastHow().acceptsMissing).toBe(false)
    expect(result.current.note).toMatchObject({ severity: 'warning', action: { label: 'Přesto vytisknout (2 čtverce mapy budou rozmazané)' } })
    expect(result.current.note!.text).toContain('2 čtverce mapy budou rozmazané')
    expect(made.save).not.toHaveBeenCalled()

    act(() => result.current.note!.action!.onClick())
    await waitFor(() => expect(made.save).toHaveBeenCalledOnce())
    expect(lastHow().acceptsMissing).toBe(true)
    await waitFor(() => expect(result.current.note).toMatchObject({ severity: 'warning' }))
    expect(result.current.note!.text).toContain('Pozor, část podkladové mapy chybí: 2 čtverce mapy budou rozmazané.')
    expect(result.current.note!.action).toBeUndefined()
  })

  it('only refuses when there is no network at all', async () => {
    made.capture.mockRejectedValue(new PrintNetworkError('nothing came'))
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const { result } = hook()
    act(() => result.current.printing.onPrint())
    await waitFor(() => expect(result.current.note).toMatchObject({ severity: 'error' }))
    expect(result.current.note!.text).toMatch(/^Podkladovou mapu se nepodařilo načíst celou/)
    expect(result.current.note!.action).toBeUndefined()
  })
})
