import { useCallback, type RefObject } from 'react'
import { Box, Button, Checkbox, CircularProgress, FormControlLabel } from '@mui/material'
import { Assignment, Category, Download, Draw, FolderOpen, Place, Print, UploadFile } from '@mui/icons-material'
import type { Discipline } from '@airq/shared-discipline'
import type { MapStyleDef, MapStyleId } from '../config/mapProviders'
import { useI18n } from '../contexts/I18nContext'
import { isMouseClick, SMALL_SCREEN, useTouch } from './deviceShape'
import { MapStyleSelector } from './MapStyleSelector'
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
 * Tools of this step: import first, exports at the right end. On a phone, also held sideways, it
 * is one row that scrolls sideways: wrapped, the nine tools of a rally took
 * half of the screen and left little of the map.
 */
export function MapTools({
  loading, onFiles, fileInputRef, onDraw, drawWhat, onPlace, onLoadSample, mapStyleId, onMapStyleChange, availableStyles, discipline,
  use1NmAfterSp, onUse1NmAfterSpChange, onOpenAnswerSheet, onExportKml, exportingKml, onPrintMap, printingMap,
}: MapToolsProps) {
  const { t } = useI18n()
  const isTouch = useTouch()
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

  return (
    <Box
      data-print-hide="true"
      data-testid="map-tools"
      sx={{
        px: { xs: 1, sm: 2 }, py: 1,
        display: 'flex', alignItems: 'center', gap: 1,
        flexWrap: 'wrap', [SMALL_SCREEN]: { flexWrap: 'nowrap', overflowX: 'auto', py: 0.5 },
        '& > *': { flexShrink: 0, whiteSpace: 'nowrap' },
        bgcolor: '#FFFFFF', borderBottom: '1px solid #E2E8F0',
      }}
    >
      <input type="file" multiple ref={fileInputRef} disabled={loading} onChange={onFileInputChange} accept=".kml,.gpx,.jpg,.jpeg,.png,application/vnd.google-earth.kml+xml,application/gpx+xml,image/jpeg,image/png" style={{ display: 'none' }} />
      <Button variant="contained" size="small" sx={toolButtonSx} onClick={() => fileInputRef.current?.click()} disabled={loading} startIcon={<UploadFile />} data-tour="import">{t('app.selectKml')}</Button>
      <Button {...TOOL_BUTTON} onClick={onDraw} disabled={loading} startIcon={<Draw />} data-tour="draw">{t(`course.${drawWhat}`)}</Button>
      {onLoadSample && (
        <Button {...TOOL_BUTTON} onClick={onLoadSample} disabled={loading} startIcon={<FolderOpen />}>{t('app.loadSample')}</Button>
      )}
      <Button {...TOOL_BUTTON} draggable onDragStart={onDragStartMarker} onClick={placeWithout('point')} startIcon={<Place />} title={pointText}>{pointText}</Button>
      {/* Shapes, not a flag: the flag is the start page in the bar above. */}
      <Button {...TOOL_BUTTON} draggable onDragStart={onDragStartGroundMarker} onClick={placeWithout('sign')} startIcon={<Category />} title={signText}>{signText}</Button>
      <MapStyleSelector
        mapStyle={mapStyleId}
        setMapStyle={onMapStyleChange}
        availableStyles={availableStyles}
      />
      {discipline === 'rally' && (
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
      {/* Results: a group of their own, so that they stay together at the right
          end also when they wrap to a second row. */}
      <Box data-tour="results" sx={{ display: 'flex', flexWrap: 'inherit', gap: 1, ml: { sm: 'auto' } }}>
        {/* Answer sheet is meaningful only for Rally — Precision has no
            corridor "from-TP" notion (corridors are 100 m one-sided and
            the polygon is degenerate, so distances would be misleading,
            feedback 2026-04-23). */}
        {discipline !== 'precision' && (
          <Button {...TOOL_BUTTON} onClick={onOpenAnswerSheet} startIcon={<Assignment />}>{t('app.answerSheet')}</Button>
        )}
        {onExportKml && (
          <Button {...TOOL_BUTTON} onClick={onExportKml} disabled={exportingKml} startIcon={exportingKml ? <CircularProgress size={18} color="inherit" /> : <Download />}>
            {t(exportingKml ? 'app.exportingKml' : 'app.exportKml')}
          </Button>
        )}
        {onPrintMap && (
          <Button {...TOOL_BUTTON} onClick={onPrintMap} disabled={printingMap} startIcon={printingMap ? <CircularProgress size={18} color="inherit" /> : <Print />}>
            {t(printingMap ? 'app.printingMap' : 'app.printMap')}
          </Button>
        )}
      </Box>
    </Box>
  )
}
