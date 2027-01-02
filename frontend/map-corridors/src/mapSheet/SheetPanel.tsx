import { useId, type ReactElement, type ReactNode } from 'react'
import { Alert, Box, Button, CircularProgress, FormControlLabel, IconButton, Slider, Stack, Switch, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import CenterFocusStrongIcon from '@mui/icons-material/CenterFocusStrong'
import TaskAltIcon from '@mui/icons-material/TaskAlt'
import ZoomInMapIcon from '@mui/icons-material/ZoomInMap'
import CloseIcon from '@mui/icons-material/Close'
import CropLandscapeIcon from '@mui/icons-material/CropLandscape'
import CropPortraitIcon from '@mui/icons-material/CropPortrait'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import FitScreenIcon from '@mui/icons-material/FitScreen'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import NoteOutlinedIcon from '@mui/icons-material/NoteOutlined'
import PaddingIcon from '@mui/icons-material/Padding'
import PlaceIcon from '@mui/icons-material/Place'
import PrintIcon from '@mui/icons-material/Print'
import ScreenRotationIcon from '@mui/icons-material/ScreenRotation'
import SquareFootIcon from '@mui/icons-material/SquareFoot'
import type { LngLat } from '@airq/shared-route-network'
import { FINGER_BUTTONS } from '../drawing/layout'
import { scaleError } from './geometry'
import { findingTexts, type CourseFindings } from './courseFindings'
import { isClear } from './onSheet'
import { SheetIcon } from './SheetButton'
import { useSheetTexts } from './texts'
import { MARGIN_UNIT, MAX_MARGIN_SHOWN, marginShown, marginStored } from './marginUnit'
import { ORIENTATIONS, PAPERS, SCALES, type MapSheet } from './types'

/** What is said once about the last step with the sheet, such as how a course went onto it. */
/** Something said in the panel; with an `action` the user can answer it there. */
export interface SheetNote { severity: 'success' | 'info' | 'warning' | 'error'; text: string; action?: { label: string; onClick: () => void } }

export interface SheetPrinting {
  isBusy: boolean
  withCorridors: boolean
  onCorridors: (withCorridors: boolean) => void
  onPrint: () => void
}

interface Props {
  sheet: MapSheet
  /** What of the course is off the sheet; null while there is no course. */
  findings: CourseFindings | null
  note: SheetNote | null
  onChange: (change: Partial<MapSheet>) => void
  /** Put the sheet around the course; without it there is no course to put it around. */
  onFit?: () => void
  onCentre: () => void
  /** Fit the view of the map to the sheet. */
  onZoom: () => void
  onRemove: () => void
  /** Bring these places into view. */
  onShow: (places: readonly LngLat[]) => void
  /** Printing, where the screen can print. */
  printing?: SheetPrinting
  onClose: () => void
}

/** One setting: its icon, its name and the control under them. */
function Setting({ icon, label, id, children }: { icon: ReactElement; label: string; id: string; children: ReactNode }) {
  return (
    <Box>
      <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', mb: 0.5, color: 'text.secondary', '& svg': { fontSize: 18 } }}>
        {icon}<Typography id={id} variant="caption" sx={{ fontWeight: 600, color: 'inherit', letterSpacing: 0.2 }}>{label}</Typography>
      </Stack>
      {children}
    </Box>
  )
}

/** The choices stand side by side and share the width; on a narrow panel the scales take two rows. */
const CHOICES = {
  display: 'grid', gridAutoFlow: 'column', gridAutoColumns: '1fr', width: '100%',
  '& .MuiToggleButton-root': { py: 0.5, gap: 0.75, textTransform: 'none', fontWeight: 600, fontSize: 13.5, lineHeight: 1.2, color: 'text.primary', '& svg': { fontSize: 19 } },
  '& .MuiToggleButton-root.Mui-selected': { bgcolor: '#EBF5FF', color: 'primary.dark', borderColor: 'primary.main', zIndex: 1, '&:hover': { bgcolor: '#DCEEFF' } },
} as const

/** What a sentence about the course looks like, with the button that shows what it names. */
function Finding({ severity, text, show, places, onShow }: { severity: 'error' | 'warning'; text: string; show: string; places: readonly LngLat[]; onShow: Props['onShow'] }) {
  return (
    <Alert severity={severity} sx={ALERT} action={(
      <Button size="small" color="inherit" startIcon={<PlaceIcon />} aria-label={`${show}: ${text}`} onClick={() => onShow(places)} sx={{ whiteSpace: 'nowrap' }}>{show}</Button>
    )}>{text}</Alert>
  )
}
const ALERT = { py: 0, px: 1.25, alignItems: 'center', '& .MuiAlert-message': { minWidth: 0, flex: 1, py: 0.75 }, '& .MuiAlert-action': { p: 0, mr: -0.5, ml: 0.5 } } as const

/**
 * Everything about the sheet in one place: what paper, how it is turned, the scale and the
 * band for the points; then what of the course does not lie well on it, and what can be done
 * with the sheet. It lies over the list of the course, never over the map it changes.
 */
export function SheetPanel({ sheet, findings, note, onChange, onFit, onCentre, onZoom, onRemove, onShow, printing, onClose }: Props) {
  const texts = useSheetTexts(), { t, whole } = texts
  const title = useId(), ids = { paper: useId(), orientation: useId(), scale: useId(), margin: useId() }
  const error = scaleError(sheet)
  /** Never nothing: a press on the chosen one keeps it. */
  const pick = <K extends keyof MapSheet>(key: K) => (_: unknown, value: MapSheet[K] | null) => { if (value !== null) onChange({ [key]: value }) }
  // A scale of a newer version of the app is shown beside those on offer here.
  const scales = SCALES.includes(sheet.scale as typeof SCALES[number]) ? SCALES : [...SCALES, sheet.scale]
  return (
    <Box role="dialog" aria-labelledby={title} data-testid="map-sheet-panel" sx={{ p: 1.5, ...FINGER_BUTTONS }}>
      <Stack direction="row" spacing={1} sx={{ alignItems: 'center', color: 'text.primary' }}>
        <SheetIcon />
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <Typography id={title} component="h2" sx={{ fontWeight: 600, color: 'inherit', lineHeight: 1.25 }}>{t('title')}</Typography>
          <Typography variant="caption" data-testid="map-sheet-name" sx={{ color: 'text.secondary', display: 'block' }}>{texts.labelOf(sheet)}</Typography>
        </Box>
        <IconButton autoFocus size="small" aria-label={t('close')} title={t('close')} onClick={onClose}><CloseIcon fontSize="small" /></IconButton>
      </Stack>

      <Stack spacing={1.25} sx={{ mt: 1.25 }}>
        {/* Side by side where the two fit, under each other in a narrow panel: a name in two lines is hard to read. */}
        <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1.25 }}>
          <Box sx={{ flex: '2 1 84px', minWidth: 0 }}>
            <Setting icon={<NoteOutlinedIcon />} label={t('paper')} id={ids.paper}>
              <ToggleButtonGroup exclusive size="small" value={sheet.paper} onChange={pick('paper')} aria-labelledby={ids.paper} sx={CHOICES}>
                {PAPERS.map((paper) => <ToggleButton key={paper} value={paper}>{paper.toUpperCase()}</ToggleButton>)}
              </ToggleButtonGroup>
            </Setting>
          </Box>
          <Box sx={{ flex: '5 1 216px', minWidth: 0 }}>
            <Setting icon={<ScreenRotationIcon />} label={t('orientation')} id={ids.orientation}>
              <ToggleButtonGroup exclusive size="small" value={sheet.orientation} onChange={pick('orientation')} aria-labelledby={ids.orientation} sx={CHOICES}>
                {ORIENTATIONS.map((orientation) => (
                  <ToggleButton key={orientation} value={orientation}>{orientation === 'landscape' ? <CropLandscapeIcon /> : <CropPortraitIcon />}{t(`orientation.${orientation}`)}</ToggleButton>
                ))}
              </ToggleButtonGroup>
            </Setting>
          </Box>
        </Stack>
        <Setting icon={<SquareFootIcon />} label={t('scale')} id={ids.scale}>
          <ToggleButtonGroup exclusive size="small" value={sheet.scale} onChange={pick('scale')} aria-labelledby={ids.scale} sx={{ ...CHOICES, gridAutoFlow: 'row', gridTemplateColumns: 'repeat(auto-fit, minmax(86px, 1fr))', '& .MuiToggleButton-root': { ...CHOICES['& .MuiToggleButton-root'], whiteSpace: 'nowrap', ml: '0 !important', borderLeft: '1px solid', borderColor: 'divider', borderRadius: '4px !important' }, gap: 0.5 }}>
            {scales.map((scale) => <ToggleButton key={scale} value={scale}>1 : {whole(scale)}</ToggleButton>)}
          </ToggleButtonGroup>
        </Setting>
        <Setting icon={<PaddingIcon />} label={`${t('margin')}: ${sheet.marginNm ? texts.margin(sheet.marginNm) : t('margin.off')}`} id={ids.margin}>
          <Box sx={{ px: 1.25 }}>
            <Slider
              // A new slider for a new band, so that a step taken back moves it, too.
              key={sheet.marginNm} size="small" defaultValue={marginShown(sheet.marginNm)} min={0} max={MAX_MARGIN_SHOWN} step={MARGIN_UNIT.step} marks={MARGIN_UNIT.marks.map((value) => ({ value, label: String(value) }))}
              valueLabelDisplay="auto" aria-labelledby={ids.margin} getAriaValueText={(value) => `${value} ${MARGIN_UNIT.name}`}
              // Only when it is let go: every place it passed would be a step to take back.
              onChangeCommitted={(_, value) => onChange({ marginNm: marginStored(value as number) })}
              sx={{ mb: 2, mt: -0.5, '& .MuiSlider-markLabel': { fontSize: 11, top: 24 } }}
            />
          </Box>
          <Typography variant="caption" sx={{ display: 'block', mt: -1, color: 'text.secondary' }}>{t('margin.hint')}</Typography>
        </Setting>

        <Stack spacing={0.75} aria-live="polite" data-testid="map-sheet-findings">
          {note && (
            <Alert severity={note.severity} sx={ALERT}>
              {note.text}
              {note.action && <div><Button size="small" color="inherit" variant="outlined" startIcon={<PrintIcon />} onClick={note.action.onClick} sx={{ mt: 0.75 }}>{note.action.label}</Button></div>}
            </Alert>
          )}
          {findings === null && <Alert severity="info" icon={<InfoOutlinedIcon fontSize="small" />} sx={ALERT}>{t('found.none')}</Alert>}
          {findings && isClear(findings) && !note && <Alert severity="success" icon={<TaskAltIcon fontSize="small" />} sx={ALERT}>{t(sheet.marginNm ? 'found.clear' : 'found.clearNoMargin')}</Alert>}
          {findings && findingTexts(findings, texts).map((found) => <Finding key={found.text} {...found} show={t('found.show')} onShow={onShow} />)}
          {error > 0.001 && <Alert severity="warning" sx={ALERT}>{t('scaleError', { percent: texts.decimal(error * 100) })}</Alert>}
        </Stack>

        <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', gap: 1 }}>
          {onFit && <Button size="small" variant="outlined" startIcon={<FitScreenIcon />} onClick={onFit}>{t('fit')}</Button>}
          <Button size="small" variant="outlined" startIcon={<CenterFocusStrongIcon />} onClick={onCentre}>{t('centre')}</Button>
          <Button size="small" variant="outlined" startIcon={<ZoomInMapIcon />} onClick={onZoom}>{t('zoom')}</Button>
        </Stack>

        {printing && (
          <Box sx={{ pt: 1.25, borderTop: 1, borderColor: 'divider' }}>
            <Stack direction="row" useFlexGap sx={{ flexWrap: 'wrap', alignItems: 'center', columnGap: 1.5, rowGap: 0.5 }}>
              <Button variant="contained" disabled={printing.isBusy} startIcon={printing.isBusy ? <CircularProgress size={18} color="inherit" /> : <PrintIcon />} onClick={printing.onPrint}>
                {t(printing.isBusy ? 'printing' : 'print')}
              </Button>
              <FormControlLabel
                control={<Switch size="small" checked={printing.withCorridors} onChange={(_, checked) => printing.onCorridors(checked)} />}
                label={t('print.corridors')} sx={{ mr: 0, '& .MuiFormControlLabel-label': { fontSize: 13.5, color: 'text.primary' } }}
              />
            </Stack>
            <Typography variant="caption" sx={{ display: 'block', mt: 0.75, color: 'text.secondary' }}>{t('print.hint')}</Typography>
          </Box>
        )}
        <Box sx={{ pt: 1, borderTop: 1, borderColor: 'divider' }}>
          <Button size="small" color="inherit" startIcon={<DeleteOutlineIcon />} onClick={onRemove} sx={{ color: 'text.secondary' }}>{t('remove')}</Button>
        </Box>
      </Stack>
    </Box>
  )
}
