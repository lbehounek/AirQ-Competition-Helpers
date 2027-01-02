import { useState, type ReactElement } from 'react'
import {
  Box, Button, Checkbox, Dialog, DialogActions, DialogContent, DialogTitle, FormControl, FormControlLabel, InputAdornment,
  InputLabel, List, ListItem, ListItemIcon, ListItemText, MenuItem, Select, Typography,
} from '@mui/material'
import {
  AltRoute, Assignment, AutoStories, Check, ContentCut, Draw, DriveFileRenameOutline, FormatListNumbered,
  HourglassEmpty, LayersClear, Place, Restore, Timeline, Title, Undo, UploadFile, WrongLocation,
} from '@mui/icons-material'
import type { GroundMarker, PhotoMarker } from '@airq/shared-route-core'
import { useDiscipline } from '../contexts/DisciplineContext'
import { useI18n } from '../contexts/I18nContext'
import { courseChangeLines, listed, type ChangeKind } from '../routeImport/courseChangeLines'
import type { CourseAnswer, CourseQuestion } from '../routeImport/courseQuestion'

const ICONS: Record<ChangeKind, ReactElement> = {
  work: <Draw />, file: <LayersClear />, corridor: <Timeline />, points: <FormatListNumbered />, leg: <AltRoute />,
  outside: <WrongLocation />, distance: <Assignment />, set: <AutoStories />, name: <DriveFileRenameOutline />,
  title: <Title />, split: <ContentCut />,
}
/** The buttons of each kind of question: staying as it is, and going on. */
const BUTTONS: Record<CourseQuestion['source'], { cancel: ReactElement; confirm: ReactElement }> = {
  drawing: { cancel: <Draw />, confirm: <Check /> },
  file: { cancel: <Undo />, confirm: <UploadFile /> },
  undo: { cancel: <Undo />, confirm: <Restore /> },
}

interface CourseChangeDialogProps {
  question: CourseQuestion
  photos: readonly PhotoMarker[]
  /** The signs on the map. */
  signs: readonly GroundMarker[]
  /** What the user has asked for and what goes on only after the answer; null for nothing. */
  waiting: 'leave' | 'reload' | 'file' | null
  /** Null = leave the course as it is. */
  onAnswer: (answer: CourseAnswer | null) => void
}

/**
 * What a changed or replaced course does to the work already done, before it is stored.
 * Mount it per question, so that the choices start anew.
 */
export function CourseChangeDialog({ question, photos, signs, waiting, onAnswer }: CourseChangeDialogProps) {
  const { t, locale } = useI18n()
  const { source, hasCourse, changes, otherSetIfRenamed, splitChoices } = question
  const renamable = changes?.photoNames.filter(({ to }) => to !== null) ?? []
  // Offered as done: the names were given by the points, and would now say another one.
  const [renames, setRenames] = useState(renamable.length > 0)
  const [split, setSplit] = useState('')
  const otherSet = (renames ? otherSetIfRenamed : changes?.otherSet) ?? []
  const { pointName } = useDiscipline()
  const lines = courseChangeLines(t, locale, question, otherSet, photos, signs, pointName)
  const cancel = () => onAnswer(null)
  return (
    <Dialog open onClose={cancel} maxWidth="sm" fullWidth aria-labelledby="course-change-title" slotProps={{ paper: { sx: { mx: { xs: 1.5, sm: 4 } } } }}>
      <DialogTitle id="course-change-title">
        {t(source === 'file' && !hasCourse ? 'course.question.file.titleDraft' : `course.question.${source}.title`)}
      </DialogTitle>
      <DialogContent sx={{ px: { xs: 2, sm: 3 }, pb: 1 }}>
        <List dense disablePadding data-testid="course-changes">
          {lines.map(({ kind, text }) => (
            <ListItem key={text} disableGutters sx={{ alignItems: 'flex-start' }}>
              <ListItemIcon sx={{ minWidth: 36, mt: 0.25, color: 'primary.main' }}>{ICONS[kind]}</ListItemIcon>
              <ListItemText primary={text} sx={{ overflowWrap: 'anywhere' }} />
            </ListItem>
          ))}
        </List>
        {splitChoices.length > 0 && (
          <FormControl fullWidth size="small" sx={{ mt: 1.5 }}>
            <InputLabel id="course-split-label" shrink>{t('course.question.split')}</InputLabel>
            <Select
              labelId="course-split-label" label={t('course.question.split')} value={split} displayEmpty notched
              onChange={event => setSplit(event.target.value)}
              startAdornment={<InputAdornment position="start"><ContentCut fontSize="small" /></InputAdornment>}
            >
              <MenuItem value="">{t('course.question.splitLater')}</MenuItem>
              {splitChoices.map(name => <MenuItem key={name} value={name}>{name}</MenuItem>)}
            </Select>
          </FormControl>
        )}
        {renamable.length > 0 && (
          <FormControlLabel
            sx={{ mt: 1, mr: 0, alignItems: 'flex-start', '& .MuiFormControlLabel-label': { pt: 1, overflowWrap: 'anywhere', minWidth: 0 } }}
            control={<Checkbox checked={renames} onChange={event => setRenames(event.target.checked)} />}
            label={t('course.question.renames', { list: listed(t, renamable.map(({ from, to }) => `${from} → ${to}`)) })}
          />
        )}
        <Box sx={{ mt: 1.5, display: 'grid', gap: 0.5, color: 'text.secondary', '& svg': { fontSize: 18 } }}>
          {hasCourse && photos.length > 0 && <Fact icon={<Place />} text={t('course.question.photosStay')} />}
          {/* The way back is lost with the page, so it must not be promised when the page goes away. */}
          {(waiting === null || waiting === 'file') && <Fact icon={<Restore />} text={t('course.question.canUndo')} />}
          {/* Otherwise it would look as if the button pressed before did nothing. */}
          {waiting && <Fact icon={<HourglassEmpty />} text={t(`course.question.waiting.${waiting}`)} />}
        </Box>
      </DialogContent>
      <DialogActions sx={{ flexWrap: 'wrap', gap: 1, px: { xs: 2, sm: 3 }, pb: 2 }}>
        {/* The focus is on the way that loses nothing. */}
        <Button onClick={cancel} startIcon={BUTTONS[source].cancel} autoFocus>{t(`course.question.${source}.cancel`)}</Button>
        <Button variant="contained" startIcon={BUTTONS[source].confirm} onClick={() => onAnswer({ renames, split: split || null })}>
          {t(`course.question.${source}.confirm`)}
        </Button>
      </DialogActions>
    </Dialog>
  )
}

/** A small line under the list. */
const Fact = ({ icon, text }: { icon: ReactElement; text: string }) => (
  <Box sx={{ display: 'flex', gap: 1, alignItems: 'center' }}>{icon}<Typography variant="body2" sx={{ color: 'inherit' }}>{text}</Typography></Box>
)
