import { useCallback, useRef, useState, type RefObject } from 'react'
import { downloadBlob } from '@airq/shared-platform'
import { useI18n } from '../contexts/I18nContext'
import type { MapProviderViewHandle } from '../map/MapProviderView'
import { reportExport } from '../usageReports'
import { mapPrintFileName } from '../utils/exportFileNames'
import { saveSheetPdf, sheetFileName, sheetPdf } from '../mapSheet/print/printSheet'
import { pageWords } from '../mapSheet/print/useSheetPrint'
import { useSheetTexts } from '../mapSheet/texts'
import type { MapSheet } from '../mapSheet/types'
import { failureText } from '../mapSheet/print/printFailure'

interface MapPrintOptions {
  mapRef: RefObject<MapProviderViewHandle | null>
  competitionName: string | null
  /** Where the course was loaded from; the save dialog of the Windows app opens there. */
  folder: string | null
  onNotice: (notice: { severity: 'info'; text: string }) => void
  /** The map sheet of the competition. With one the user is asked what to print. */
  sheet?: MapSheet | null
}

/**
 * Draws the map on an A4 sheet and saves it. `printingMap` is true from the click until
 * it is saved or has failed.
 *
 * A competition with a map sheet can be printed two ways, so `printMap` first sets `asking`
 * and the screen shows the question (mapSheet/PrintChoice.tsx); `printAs` then prints.
 */
export function useMapPrint({ mapRef, competitionName, folder, onNotice, sheet = null }: MapPrintOptions) {
  const { t } = useI18n()
  const sheetTexts = useSheetTexts()
  const [asking, setAsking] = useState(false)
  const [printingMap, setPrintingMap] = useState(false)
  // A second click can come before the button is drawn as disabled, and a second sheet
  // at the same time is what makes a weak graphics card give up.
  const isRunning = useRef(false)
  /** Gives the running print up: the wait for the base map has no fixed end. */
  const stop = useRef<AbortController | null>(null)

  const printAs = useCallback(async (what: 'course' | 'sheet') => {
    setAsking(false)
    const map = mapRef.current
    if (!map || isRunning.current) return
    isRunning.current = true
    setPrintingMap(true)
    const giveUp = stop.current = new AbortController()
    try {
      if (what === 'sheet' && sheet) {
        // The same map with the same photos and signs, laid onto the sheet at true scale.
        const { blob, warnings, isOtherMap } = await sheetPdf(sheet, pageWords(sheetTexts, sheet, competitionName), (page) => map.captureForPrint(page, giveUp.signal))
        const isSaved = await saveSheetPdf(blob, sheetFileName(competitionName, sheet), folder)
        reportExport('map_print', 'ok')
        if (isSaved) onNotice({ severity: 'info', text: [sheetTexts.t('print.done'), ...(isOtherMap ? [sheetTexts.t('print.otherMap')] : [])].join(' ') })
        if (warnings.length) alert(`${t('app.printMap')}:\n\n${warnings.join('\n')}`)
        return
      }
      const { blob, warnings, isOtherMap } = await map.captureForPrint(undefined, giveUp.signal)
      const electronAPI = window.electronAPI
      const fileName = mapPrintFileName(competitionName, new Date())
      if (electronAPI?.saveMapImage) {
        // Electron: save via native dialog. Raw bytes over structured-clone
        // IPC — the previous FileReader→base64 path inflated the payload by
        // 33% and materialized a giant string, tripping the main-process
        // size cap on high-DPI machines ("Image data too large").
        const imageData = new Uint8Array(await blob.arrayBuffer())
        // Round-5: chosen folder is no longer auto-promoted to workingDir.
        await electronAPI.saveMapImage(imageData, folder || undefined, fileName)
      } else {
        downloadBlob(blob, fileName)
      }

      reportExport('map_print', 'ok')
      if (isOtherMap) onNotice({ severity: 'info', text: t('app.printOtherMap') })
      // Surface non-fatal warnings (e.g. ground markers rendered as fallback diamonds
      // because their SVG failed to load). On a competition map this matters.
      if (warnings.length) {
        alert(`${t('app.printMap')}:\n\n${warnings.join('\n')}`)
      }
    } catch (err) {
      console.error('Map print failed:', err)
      reportExport('map_print', 'failed')
      // One translated message for both prints; nothing when the user gave it up. The words
      // of an Error are English and for the log only.
      const failure = failureText(err)
      if (failure) alert(failure === 'print.contextLost' ? t('errors.printContextLost') : sheetTexts.t(failure === 'print.network' ? 'print.network' : 'print.failed'))
    } finally {
      isRunning.current = false
      setPrintingMap(false)
    }
  }, [mapRef, competitionName, folder, onNotice, t, sheet, sheetTexts])

  /** The button: asks first when there is a sheet to choose. */
  const printMap = useCallback(() => {
    if (sheet) setAsking(true)
    else void printAs('course')
  }, [sheet, printAs])

  const cancelPrint = useCallback(() => stop.current?.abort(), [])
  return { printMap, printingMap, printAs, cancelPrint, askingWhatToPrint: asking, stopAsking: useCallback(() => setAsking(false), []) }
}
