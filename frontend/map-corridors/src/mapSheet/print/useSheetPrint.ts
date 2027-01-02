import { useEffect, useRef, useState } from 'react'
import type { DisciplineConfig } from '@airq/shared-route-core'
import type { CourseDrawing } from '@airq/shared-route-network'
import { getMapboxAccessToken, getStyleAttribution, getStyleForId, type MapStyleId } from '../../config/mapProviders'
import { captureMapForPrint } from '../../utils/mapCapture'
import { failureOf } from './printFailure'
import { beginPrint, cancelPrint, endPrint, usePrintRunning } from './printRun'
import type { SheetNote, SheetPrinting } from '../SheetPanel'
import { useSheetTexts, type SheetTexts } from '../texts'
import type { MapSheet } from '../types'
import { drawingOverlays } from './drawingOnSheet'
import { saveSheetPdf, sheetFileName, sheetPdf } from './printSheet'

/** What is written on the page of a sheet, in the language of the app. */
export const pageWords = ({ t, whole }: SheetTexts, sheet: MapSheet, competitionName: string | null) => ({
  scale: t('page.scale', { scale: whole(sheet.scale) }),
  caption: [competitionName, t('page.trueSize')].filter(Boolean).join(' · '),
  title: competitionName ?? t('title'),
})

interface Options {
  sheet: MapSheet | null
  drawing: CourseDrawing
  /** What the corridors of the course are computed with. */
  corridors: DisciplineConfig
  styleId: MapStyleId
  competitionName: string | null
  folder: string | null
}

/**
 * Printing the sheet from the drawing: the course as it is drawn now, whether it was used or
 * not. `note` says how the last print went; `printing.isBusy` is true while any print of a
 * map runs, from the click until the file is saved or the print has failed. Only one runs at
 * a time in the whole app (printRun.ts), and it is given up when the drawing is closed: a
 * PDF that arrives by itself minutes later is nobody's.
 */
export function useSheetPrint({ sheet, drawing, corridors, styleId, competitionName, folder }: Options): { printing: SheetPrinting; note: SheetNote | null } {
  const texts = useSheetTexts(), { t } = texts
  const isBusy = usePrintRunning()
  const [withCorridors, setCorridors] = useState(false)
  // What was said about a print holds for the sheet that was printed: moved or changed, it is another one.
  const [said, setNote] = useState<{ about: MapSheet; note: SheetNote } | null>(null)
  /** The print this drawing started, to give it up when the drawing goes. */
  const own = useRef<AbortSignal | null>(null)
  useEffect(() => () => { if (own.current) cancelPrint() }, [])

  /** `acceptsMissing`: the user was told how many squares are missing and prints all the same. */
  const onPrint = async (acceptsMissing = false) => {
    const signal = sheet && beginPrint()
    if (!sheet || !signal) return
    own.current = signal
    setNote(null)
    try {
      const style = getStyleForId(styleId)
      const { points, ...course } = drawingOverlays(drawing, withCorridors ? corridors : null)
      const { blob, isOtherMap, missing } = await sheetPdf(sheet, pageWords(texts, sheet, competitionName), (page) => captureMapForPrint({
        page, style, attribution: getStyleAttribution(style), accessToken: getMapboxAccessToken(), markers: [], signal, acceptsMissing, ...course,
      }), points)
      // Given up while the file was being made: it must not be saved.
      if (signal.aborted) return
      if (await saveSheetPdf(blob, sheetFileName(competitionName, sheet), folder)) {
        const text = [t('print.done'), ...(isOtherMap ? [t('print.otherMap')] : []), ...(missing ? [t('print.doneMissing', { squares: texts.squares(missing) })] : [])].join(' ')
        setNote({ about: sheet, note: { severity: missing ? 'warning' : 'success', text } })
      }
    } catch (error) {
      const failure = failureOf(error)
      if (failure.kind === 'cancelled') return
      console.error('[map sheet] the sheet was not printed:', error)
      const note: SheetNote = failure.kind === 'someMissing'
        ? { severity: 'warning', text: t('print.someMissing', { squares: texts.squares(failure.missing) }), action: { label: t('print.anyway', { squares: texts.squares(failure.missing) }), onClick: () => void onPrint(true) } }
        : { severity: 'error', text: t(failure.kind === 'network' ? 'print.network' : failure.kind === 'contextLost' ? 'print.contextLost' : 'print.failed') }
      setNote({ about: sheet, note })
    } finally {
      own.current = null
      endPrint(signal)
    }
  }
  return { printing: { isBusy, withCorridors, onCorridors: setCorridors, onPrint: () => void onPrint() }, note: said?.about === sheet ? said.note : null }
}
