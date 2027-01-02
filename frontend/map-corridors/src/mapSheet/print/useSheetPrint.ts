import { useRef, useState } from 'react'
import type { DisciplineConfig } from '@airq/shared-route-core'
import type { CourseDrawing } from '@airq/shared-route-network'
import { getMapboxAccessToken, getStyleAttribution, getStyleForId, type MapStyleId } from '../../config/mapProviders'
import { captureMapForPrint } from '../../utils/mapCapture'
import { failureText } from './printFailure'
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
 * not. `note` says how the last print went; `printing.isBusy` is true from the click until the
 * file is saved or the print has failed.
 */
export function useSheetPrint({ sheet, drawing, corridors, styleId, competitionName, folder }: Options): { printing: SheetPrinting; note: SheetNote | null } {
  const texts = useSheetTexts(), { t } = texts
  const [isBusy, setBusy] = useState(false)
  const [withCorridors, setCorridors] = useState(false)
  // What was said about a print holds for the sheet that was printed: moved or changed, it is another one.
  const [said, setNote] = useState<{ about: MapSheet; note: SheetNote } | null>(null)
  // A second click can come before the button is drawn as disabled, and two pages at once are what makes a weak graphics card give up.
  const isRunning = useRef(false)
  /** Gives the running print up. */
  const stop = useRef<AbortController | null>(null)
  const onPrint = async () => {
    if (!sheet || isRunning.current) return
    isRunning.current = true
    setBusy(true)
    setNote(null)
    const giveUp = stop.current = new AbortController()
    try {
      const style = getStyleForId(styleId)
      const { points, ...course } = drawingOverlays(drawing, withCorridors ? corridors : null)
      const { blob, isOtherMap } = await sheetPdf(sheet, pageWords(texts, sheet, competitionName), (page) => captureMapForPrint({
        page, style, attribution: getStyleAttribution(style), accessToken: getMapboxAccessToken(), markers: [], signal: giveUp.signal, ...course,
      }), points)
      if (await saveSheetPdf(blob, sheetFileName(competitionName, sheet), folder)) {
        setNote({ about: sheet, note: { severity: 'success', text: [t('print.done'), ...(isOtherMap ? [t('print.otherMap')] : [])].join(' ') } })
      }
    } catch (error) {
      console.error('[map sheet] the sheet was not printed:', error)
      const failure = failureText(error)
      if (failure) setNote({ about: sheet, note: { severity: 'error', text: t(failure) } })
    } finally {
      isRunning.current = false
      setBusy(false)
    }
  }
  return { printing: { isBusy, withCorridors, onCorridors: setCorridors, onPrint: () => void onPrint(), onCancel: () => stop.current?.abort() }, note: said?.about === sheet ? said.note : null }
}
