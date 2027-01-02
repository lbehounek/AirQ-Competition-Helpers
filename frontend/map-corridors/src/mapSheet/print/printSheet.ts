import { downloadBlob } from '@airq/shared-platform'
import { slugifyForFilename } from '@airq/shared-storage'
import type { PrintCaptureResult, PrintPage } from '../../utils/mapCapture'
import { pageMm } from '../geometry'
import type { MapSheet } from '../types'
import { pageFor, type PagePoint, type PageWords } from './drawPage'
import { planPage } from './pagePlan'
import { pdfOfJpeg } from './pdf'

/** `map-sheet-slany-2027-a4-200000.pdf`: what it is, of which competition, and how to tell two sheets apart. */
export function sheetFileName(competitionName: string | null, { paper, scale }: MapSheet): string {
  const slug = competitionName ? slugifyForFilename(competitionName) : ''
  return ['map-sheet', ...(slug ? [slug] : []), paper, scale].join('-') + '.pdf'
}

/**
 * The sheet as a PDF whose page is exactly the paper, with the map true to scale on it.
 * `capture` draws the page: whoever knows the base map and what lies on it, the drawing or
 * the photo map. `points` get their names on plates beside them. `isOtherMap` and `warnings` are those of every print (utils/mapCapture.ts).
 */
export async function sheetPdf(sheet: MapSheet, words: PageWords & { title: string }, capture: (page: PrintPage) => Promise<PrintCaptureResult>, points: readonly PagePoint[] = []): Promise<PrintCaptureResult> {
  const plan = planPage(sheet)
  const { blob: picture, ...said } = await capture(pageFor(plan, sheet.scale, words, points))
  const pdf = pdfOfJpeg(new Uint8Array(await picture.arrayBuffer()), plan, pageMm(sheet), words.title)
  // What the capture said of the picture holds for the page: its warnings, its other base map, its missing squares.
  return { ...said, blob: new Blob([pdf as BlobPart], { type: 'application/pdf' }) }
}

/** The bytes as base64, piece by piece: all at once is more arguments than a function may get. */
function base64Of(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 0x8000) text += String.fromCharCode(...bytes.subarray(at, at + 0x8000))
  return btoa(text)
}

/**
 * Give the PDF to the user: through the save dialog of the Windows app, which opens in
 * `folder`, or as a download. False when the dialog was closed without saving.
 */
export async function saveSheetPdf(blob: Blob, fileName: string, folder: string | null): Promise<boolean> {
  const savePdf = window.electronAPI?.savePdf
  if (!savePdf) { downloadBlob(blob, fileName); return true }
  return await savePdf(base64Of(new Uint8Array(await blob.arrayBuffer())), fileName, folder || undefined) !== null
}
