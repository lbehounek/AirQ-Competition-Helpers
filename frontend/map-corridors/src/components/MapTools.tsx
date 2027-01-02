import { useCallback, useRef, type ReactElement, type RefObject } from 'react'
import { Box, Button, Checkbox, CircularProgress, FormControlLabel } from '@mui/material'
import { Assignment, Category, Download, Draw, FolderOpen, Place, Print, SatelliteAlt, Signpost, Straighten, UploadFile } from '@mui/icons-material'
import { traitsOf, type Discipline } from '@airq/shared-discipline'
import type { MapStyleDef, MapStyleId } from '../config/mapProviders'
import { useI18n } from '../contexts/I18nContext'
import { isMouseClick, SMALL_SCREEN, useTouch } from './deviceShape'
import { MapStyleSelector } from './MapStyleSelector'
import { MoreTools, type MoreTool, type ToolGroup } from './mapTools/MoreTools'
import { isGivenUp, useToolFit, type GivenUp } from './mapTools/toolFit'
import { TOOL_BUTTON, toolButtonSx } from './toolButton'

interface MapToolsProps {
  /** The stored session is still being opened: nothing can be imported yet. */
  loading: boolean
  onFiles: (files: File[]) => Promise<void>
  /** The one place files are chosen in; the empty map opens it as well. */
  fileInputRef: RefObject<HTMLInputElement | null>
  /** Opens the drawing of the course. */
  onDraw: () => void
  /** What there is to draw: the first course or the current one. That a drawing was begun says the banner. */
  drawWhat: 'draw' | 'edit'
  /** Puts a photo place or a sign on the map without dragging: by a finger or with the keyboard. */
  onPlace: (kind: 'point' | 'sign') => void
  /** Left out when no sample competition is bundled. */
  onLoadSample?: () => void
  mapStyleId: MapStyleId
  onMapStyleChange: (id: MapStyleId) => void
  availableStyles: MapStyleDef[]
  discipline: Discipline
  use1NmAfterSp: boolean
  onUse1NmAfterSpChange: (on: boolean) => void
  onOpenAnswerSheet: () => void
  /** Left out when there is nothing to export. */
  onExportKml?: () => void
  exportingKml: boolean
  /** Left out when there is no route to print. */
  onPrintMap?: () => void
  /** The map sheet, among the outputs in "More": it is laid and printed in the drawing, which this opens. */
  mapSheet?: { label: string; icon: ReactElement; onOpen: () => void }
  /** The sheet is being drawn, which takes many seconds on a slow computer. */
  printingMap: boolean
}

/** Drag source for placing photo markers */
const onDragStartMarker = (e: React.DragEvent) => {
  e.dataTransfer.setData('application/x-photo-marker', '1')
  e.dataTransfer.effectAllowed = 'copy'
}

/** Drag source for placing ground markers */
const onDragStartGroundMarker = (e: React.DragEvent) => {
  e.dataTransfer.setData('application/x-ground-marker', '1')
  e.dataTransfer.effectAllowed = 'copy'
}

/**
 * Tools of this step in one row: import first, the outputs at the right end, and in "More"
 * whatever has no room (mapTools/toolFit.ts). Wrapped, the nine tools of a rally took half of
 * the screen of a phone and two rows of a notebook.
 */
export function MapTools({
  loading, onFiles, fileInputRef, onDraw, drawWhat, onPlace, onLoadSample, mapStyleId, onMapStyleChange, availableStyles, discipline,
  use1NmAfterSp, onUse1NmAfterSpChange, onOpenAnswerSheet, onExportKml, exportingKml, onPrintMap, printingMap, mapSheet,
}: MapToolsProps) {
  const { t, locale } = useI18n()
  const isTouch = useTouch()
  const row = useRef<HTMLDivElement>(null)
  // Answer sheet is meaningful for Rally and ultralights — Precision has no
  // corridor "from-TP" notion (corridors are 100 m one-sided and
  // the polygon is degenerate, so distances would be misleading,
  // feedback 2026-04-23).
  const { nearStartOption: isRally, answerSheet: hasAnswerSheet } = traitsOf(discipline)
  const { level, settled } = useToolFit(row, JSON.stringify([locale, isTouch, drawWhat, isRally, hasAnswerSheet, !onLoadSample, !onExportKml, !onPrintMap, availableStyles.length]), `${exportingKml} ${printingMap}`)
  /** Whether the row has no room for this any more. */
  const isOut = (what: GivenUp, at = level) => isGivenUp(what, at)
  const pointText = t(isTouch ? 'app.placePoint' : 'app.dragToPlace'), signText = t(isTouch ? 'app.placeSign' : 'app.dragToPlaceGround')
  /** The mouse drags these two, and its click does nothing. */
  const placeWithout = (kind: 'point' | 'sign') => (event: React.MouseEvent) => { if (!isMouseClick(event)) onPlace(kind) }

  const onFileInputChange = useCallback(async (e: React.ChangeEvent<HTMLInputElement>) => {
    const input = e.target
    const selected = Array.from(input.files ?? [])
    if (selected.length === 0) return
    try {
      await onFiles(selected)
    } finally {
      // allow selecting the same file again later, above all one that failed and
      // has been repaired meanwhile
      input.value = ''
    }
  }, [onFiles])

  /** What takes many seconds, in the row or in "More". */
  const exportText = t(exportingKml ? 'app.exportingKml' : 'app.exportKml'), printText = t(printingMap ? 'app.printingMap' : 'app.printMap')
  const outputsAt = (at: number): (MoreTool | false | undefined)[] => [
    isOut('results', at) && hasAnswerSheet && { id: 'answerSheet', icon: <Assignment />, label: t('app.answerSheet'), onClick: onOpenAnswerSheet },
    isOut('export', at) && onExportKml && { id: 'export', icon: <Download />, label: exportText, onClick: onExportKml, isBusy: exportingKml, staysOpen: true },
    isOut('results', at) && onPrintMap && { id: 'print', icon: <Print />, label: printText, onClick: onPrintMap, isBusy: printingMap, staysOpen: true },
    mapSheet && { id: 'mapSheet', icon: mapSheet.icon, label: mapSheet.label, onClick: mapSheet.onOpen },
  ]
  const allGroupsAt = (at: number): { id: string; title: string; tools: (MoreTool | false | undefined)[] }[] => [
    { id: 'place', title: t('app.more.place'), tools: isOut('place', at) ? [
      { id: 'point', icon: <Place />, label: t('app.more.photo'), onClick: () => onPlace('point') },
      { id: 'sign', icon: <Category />, label: t('app.more.sign'), onClick: () => onPlace('sign') },
    ] : [] },
    { id: 'outputs', title: t('app.more.outputs'), tools: outputsAt(at) },
    { id: 'baseMap', title: t('app.more.baseMap'), tools: isOut('baseMap', at) ? availableStyles.map((style): MoreTool => ({
      id: style.id, icon: style.category === 'Streets' ? <Signpost /> : <SatelliteAlt />, isChosen: style.id === mapStyleId, onClick: () => onMapStyleChange(style.id),
      label: `${t(style.category === 'Streets' ? 'app.toggleBase.streets' : 'app.toggleBase.satellite')}: ${style.label}`,
    })) : [] },
    { id: 'corridor', title: t('app.more.corridor'), tools: [
      isOut('option', at) && isRally && { id: 'option', icon: <Straighten />, label: t('app.use1NmAfterSp'), isOn: use1NmAfterSp, staysOpen: true, onClick: () => onUse1NmAfterSpChange(!use1NmAfterSp) },
    ] },
    { id: 'sample', title: t('app.more.sample'), tools: [
      isOut('option', at) && onLoadSample && { id: 'sample', icon: <FolderOpen />, label: t('app.loadSample'), onClick: onLoadSample, disabled: loading },
    ] },
  ]
  /** What "More" has when the row has given up this much. */
  const groupsAt = (at: number) => allGroupsAt(at).map(({ tools, ...group }): ToolGroup => ({ ...group, tools: tools.filter((tool) => typeof tool === 'object') })).filter(({ tools }) => tools.length > 0)
  const placeButton = (kind: 'point' | 'sign', text: string) => (
    <Button
      {...TOOL_BUTTON} draggable onDragStart={kind === 'point' ? onDragStartMarker : onDragStartGroundMarker} onClick={placeWithout(kind)}
      // Shapes, not a flag: the flag is the start page in the bar above.
      startIcon={kind === 'point' ? <Place /> : <Category />} title={text} aria-label={text}
    >
      {isOut('placeWords') ? t(`app.placeShort.${kind}`) : text}
    </Button>
  )

  return (
    <Box
      ref={row} data-print-hide="true" data-testid="map-tools"
      sx={{
        px: { xs: 1, sm: 2 }, py: 1,
        display: 'flex', alignItems: 'center', gap: 1, overflow: 'hidden', [SMALL_SCREEN]: { py: 0.5 },
        '& > *': { flexShrink: 0, whiteSpace: 'nowrap' }, ...(isOut('provider') && { '& .map-provider': { display: 'none' } }),
        // Nothing is left to give up: at 320 px it is a matter of a few pixels between the words.
        ...(isOut('importWords') && { gap: 0.75, '& .MuiButton-root': { px: 1.1 }, '& .MuiButton-startIcon': { ml: 0, mr: 0.5 } }),
        bgcolor: '#FFFFFF', borderBottom: '1px solid #E2E8F0',
      }}
    >
      <input type="file" multiple ref={fileInputRef} disabled={loading} onChange={onFileInputChange} accept=".kml,.gpx,.jpg,.jpeg,.png,application/vnd.google-earth.kml+xml,application/gpx+xml,image/jpeg,image/png" style={{ display: 'none' }} />
      <Button variant="contained" size="small" sx={toolButtonSx} onClick={() => fileInputRef.current?.click()} disabled={loading} startIcon={<UploadFile />} data-tour="import" aria-label={t('app.selectKml')} title={t('app.selectKml')}>
        {t(isOut('importWords') ? 'app.selectKmlShort' : 'app.selectKml')}
      </Button>
      <Button {...TOOL_BUTTON} onClick={onDraw} disabled={loading} startIcon={<Draw />} data-tour="draw">{t(`course.${drawWhat}`)}</Button>
      {onLoadSample && !isOut('option') && (
        <Button {...TOOL_BUTTON} onClick={onLoadSample} disabled={loading} startIcon={<FolderOpen />}>{t('app.loadSample')}</Button>
      )}
      {!isOut('place') && placeButton('point', pointText)}
      {!isOut('place') && placeButton('sign', signText)}
      {!isOut('baseMap') && (
        <MapStyleSelector
          mapStyle={mapStyleId}
          setMapStyle={onMapStyleChange}
          availableStyles={availableStyles}
        />
      )}
      {isRally && !isOut('option') && (
        <FormControlLabel
          sx={{ mx: 0, '& .MuiFormControlLabel-label': { fontSize: 13, color: 'text.primary' } }}
          control={
            <Checkbox
              size="small"
              checked={use1NmAfterSp}
              onChange={(e) => onUse1NmAfterSpChange(e.target.checked)}
            />
          }
          label={t('app.use1NmAfterSp')}
        />
      )}
      {/* Results: a group of their own at the right end. */}
      {!isOut('results') && (
        <Box data-tour="results" sx={{ display: 'flex', gap: 1, ml: 'auto', '& > *': { flexShrink: 0 } }}>
          {hasAnswerSheet && <Button {...TOOL_BUTTON} onClick={onOpenAnswerSheet} startIcon={<Assignment />}>{t('app.answerSheet')}</Button>}
          {onExportKml && !isOut('export') && (
            <Button {...TOOL_BUTTON} onClick={onExportKml} disabled={exportingKml} startIcon={exportingKml ? <CircularProgress size={18} color="inherit" /> : <Download />}>{exportText}</Button>
          )}
          {onPrintMap && (
            <Button {...TOOL_BUTTON} onClick={onPrintMap} disabled={printingMap} startIcon={printingMap ? <CircularProgress size={18} color="inherit" /> : <Print />}>{printText}</Button>
          )}
        </Box>
      )}
      <MoreTools groups={groupsAt(settled)} measured={level === settled ? undefined : groupsAt(level)} hasResults={isOut('results')} isWordless={isOut('moreWord')} />
    </Box>
  )
}
