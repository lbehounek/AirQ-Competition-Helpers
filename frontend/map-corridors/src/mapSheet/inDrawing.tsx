// What the screen of the drawing uses of the map sheet. Everything else of the sheet stays
// in this folder, so that the screen itself gains a few lines only.
import { Alert, Button } from '@mui/material'
import type { DisciplineConfig } from '@airq/shared-route-core'
import type { CourseDrawing } from '@airq/shared-route-network'
import type { MapStyleId } from '../config/mapProviders'
import { isClear } from './onSheet'
import { useSheetPrint } from './print/useSheetPrint'
import { findingTexts } from './courseFindings'
import { SHEET_TOOL, SheetIcon } from './SheetButton'
import { SheetPanel } from './SheetPanel'
import { useSheetTexts } from './texts'
import type { useSheetInDrawing } from './useSheetInDrawing'

type Paper = ReturnType<typeof useSheetInDrawing>

/** The panel of the sheet as it lies over the list of the course, with the print of the drawing. */
export function SheetInDrawing({ paper, drawing, corridors, styleId, competitionName, folder }: {
  paper: Paper; drawing: CourseDrawing; corridors: DisciplineConfig; styleId: MapStyleId; competitionName: string | null; folder: string | null
}) {
  const { printing, note } = useSheetPrint({ sheet: paper.sheet, drawing, corridors, styleId, competitionName, folder })
  if (!paper.sheet) return null
  /** The button that was pressed goes away with the panel, and the focus must not. */
  const andFocus = (action: () => void) => () => { action(); document.getElementById(SHEET_TOOL)?.focus() }
  const close = andFocus(paper.close)
  return (
    <div onKeyDown={(event) => { if (event.key === 'Escape') { event.preventDefault(); close() } }}>
      <SheetPanel
        sheet={paper.sheet} findings={paper.findings} note={note ?? paper.note} onChange={paper.set} onFit={paper.fit} onCentre={paper.centre} onZoom={paper.zoom}
        onRemove={andFocus(paper.remove)} onShow={paper.show} printing={printing} onClose={close}
      />
    </div>
  )
}

/**
 * One line among the messages of the course while the panel of the sheet is closed: what of
 * the course is off the sheet. Somebody who draws has to see it without looking for it, and
 * a course that lies well on its sheet needs no line at all.
 */
export function SheetInList({ paper }: { paper: Paper }) {
  const texts = useSheetTexts()
  if (paper.isOpen || !paper.sheet || !paper.findings || isClear(paper.findings)) return null
  const found = findingTexts(paper.findings, texts)
  return (
    <Alert
      severity={found[0].severity} icon={<SheetIcon fontSize="small" />} data-testid="map-sheet-line"
      sx={{ mb: 1, py: 0, px: 1.25, '& .MuiAlert-message': { minWidth: 0, flex: 1 } }}
    >
      <b>{texts.t('inList')}:</b> {found.map(({ text }) => text).join(' ')}
      <div><Button size="small" color="inherit" startIcon={<SheetIcon />} onClick={paper.open}>{texts.t('inList.open')}</Button></div>
    </Alert>
  )
}
