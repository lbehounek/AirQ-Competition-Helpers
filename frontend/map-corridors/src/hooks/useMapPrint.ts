import { useCallback, useState, type RefObject } from 'react'
import { downloadBlob } from '@airq/shared-platform'
import { useI18n } from '../contexts/I18nContext'
import type { MapProviderViewHandle } from '../map/MapProviderView'
import { reportExport } from '../usageReports'
import { mapPrintFileName } from '../utils/exportFileNames'
import { saveSheetPdf, sheetFileName, sheetPdf } from '../mapSheet/print/printSheet'
import { pageWords } from '../mapSheet/print/useSheetPrint'
import { useSheetTexts } from '../mapSheet/texts'
import type { MapSheet } from '../mapSheet/types'
import { failureOf } from '../mapSheet/print/printFailure'
import { beginPrint, cancelPrint, endPrint, usePrintRunning } from '../mapSheet/print/printRun'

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
  // One print at a time in the whole app, whoever started it (mapSheet/print/printRun.ts): a
  // second sheet at the same time is what makes a weak graphics card give up.
  const printingMap = usePrintRunning()

  const printAs = useCallback(async (what: 'course' | 'sheet', acceptsMissing = false) => {
    setAsking(false)
    const map = mapRef.current, signal = map && beginPrint()
    if (!map || !signal) return
    const how = { signal, acceptsMissing }
    /** What is said when some squares of the base map are missing in a finished print. */
    const mind = (missing: number) => (missing ? [sheetTexts.t('print.doneMissing', { squares: sheetTexts.squares(missing) })] : [])
    try {
      if (what === 'sheet' && sheet) {
        // The same map with the same photos and signs, laid onto the sheet at true scale.
        const { blob, warnings, isOtherMap, missing } = await sheetPdf(sheet, pageWords(sheetTexts, sheet, competitionName), (page) => map.captureForPrint(page, how))
        if (signal.aborted) return
        const isSaved = await saveSheetPdf(blob, sheetFileName(competitionName, sheet), folder)
        reportExport('map_print', 'ok')
        if (isSaved) onNotice({ severity: 'info', text: [sheetTexts.t('print.done'), ...(isOtherMap ? [sheetTexts.t('print.otherMap')] : []), ...mind(missing)].join(' ') })
        if (warnings.length) alert(`${t('app.printMap')}:\n\n${warnings.join('\n')}`)
        return
      }
      const { blob, warnings, isOtherMap, missing } = await map.captureForPrint(undefined, how)
      // Given up while the picture was being made: it must not be saved.
      if (signal.aborted) return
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
      const notes = [...(isOtherMap ? [t('app.printOtherMap')] : []), ...mind(missing)]
      if (notes.length) onNotice({ severity: 'info', text: notes.join(' ') })
      // Surface non-fatal warnings (e.g. ground markers rendered as fallback diamonds
      // because their SVG failed to load). On a competition map this matters.
      if (warnings.length) {
        alert(`${t('app.printMap')}:\n\n${warnings.join('\n')}`)
      }
    } catch (err) {
      const failure = failureOf(err)
      // Given up by the user: no failure, nothing to report and nothing to say.
      if (failure.kind === 'cancelled') return
      console.error('Map print failed:', err)
      reportExport('map_print', 'failed')
      if (failure.kind === 'someMissing') {
        // The map came but for some squares: the user decides, knowing how many. The print
        // that follows begins after this one has ended, below.
        const squares = sheetTexts.squares(failure.missing)
        if (window.confirm(`${sheetTexts.t('print.someMissing', { squares })}\n\n${sheetTexts.t('print.anyway', { squares })}?`)) setTimeout(() => void printAs(what, true), 0)
        return
      }
      // In the words of the app; those of an Error are English and for the log only. The
      // print of the course must not speak of a sheet.
      alert(failure.kind === 'contextLost' ? t('errors.printContextLost')
        : failure.kind === 'network' ? sheetTexts.t('print.network')
          : sheetTexts.t(what === 'sheet' ? 'print.failed' : 'print.courseFailed'))
    } finally {
      endPrint(signal)
    }
  }, [mapRef, competitionName, folder, onNotice, t, sheet, sheetTexts])

  /** The button: asks first when there is a sheet to choose. */
  const printMap = useCallback(() => {
    if (sheet) setAsking(true)
    else void printAs('course')
  }, [sheet, printAs])

  return { printMap, printingMap, printAs, cancelPrint, askingWhatToPrint: asking, stopAsking: useCallback(() => setAsking(false), []) }
}
