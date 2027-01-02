import { useState, type FormEvent } from 'react'
import { Box, Button, CircularProgress, TextField, Typography } from '@mui/material'
import ArchiveIcon from '@mui/icons-material/ArchiveOutlined'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import EditIcon from '@mui/icons-material/EditOutlined'
import { DEFAULT_UL_CLASS, MAX_NAME_LENGTH, type CompetitionMetadata, type Discipline, type UlClass } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'
import { useNextFocus } from '../useNextFocus'
import { DisciplineToggle } from './DisciplineToggle'
import { UlClassToggle } from './UlClassToggle'

interface Props {
  competition: CompetitionMetadata
  /** null: set by a newer version of the app, so there is nothing to choose from here. */
  discipline: Discipline | null
  /** Resolves to false when the name was not stored; the typed text then stays. */
  onRename: (name: string) => Promise<boolean>
  onDiscipline: (next: Discipline) => Promise<void>
  /** The class of a competition of ultralights. */
  onUlClass: (next: UlClass) => Promise<void>
  /** Save the whole competition to one file. */
  onSaveFile: () => void
  onDelete: () => void
}

/** Name, discipline and removal of the open competition. The only place to change them. */
export function CompetitionHeader({ competition, discipline, onRename, onDiscipline, onUlClass, onSaveFile, onDelete }: Props) {
  const { t } = useI18n()
  /** The text being edited; null while the name is only shown. */
  const [draft, setDraft] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const focusNext = useNextFocus()

  /** Back to the plain name, with the focus on the button that started the edit. */
  const stopEditing = () => {
    setDraft(null)
    focusNext(() => document.querySelector<HTMLElement>('[data-action="rename"]'))
  }

  const save = async (e: FormEvent) => {
    e.preventDefault()
    const name = draft?.trim()
    if (busy || !name) return
    if (name !== competition.name) {
      setBusy(true)
      const stored = await onRename(name)
      setBusy(false)
      if (!stored) return
    }
    stopEditing()
  }

  const changeDiscipline = async (next: Discipline) => {
    setBusy(true)
    await onDiscipline(next)
    setBusy(false)
    // Being disabled while it is stored took the focus from the pressed button.
    focusNext(() => document.querySelector<HTMLElement>('main [role="group"] [aria-pressed="true"]'))
  }

  const changeUlClass = async (next: UlClass) => {
    setBusy(true)
    await onUlClass(next)
    setBusy(false)
    focusNext(() => document.querySelector<HTMLElement>('[data-testid="ul-class"] [aria-pressed="true"]'))
  }

  if (draft !== null) {
    return (
      <Box component="form" onSubmit={save} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
        <TextField
          autoFocus
          size="small"
          label={t('competition.name')}
          value={draft}
          disabled={busy}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Escape' && !busy) stopEditing() }}
          slotProps={{ htmlInput: { maxLength: MAX_NAME_LENGTH } }}
          sx={{ flex: '1 1 220px', minWidth: 0 }}
        />
        <Button type="submit" variant="contained" disabled={busy || !draft.trim()} startIcon={busy ? <CircularProgress size={18} color="inherit" /> : <CheckIcon />}>
          {t(busy ? 'competition.saving' : 'competition.renameSave')}
        </Button>
        <Button startIcon={<CloseIcon />} onClick={stopEditing} disabled={busy}>{t('competition.cancelDelete')}</Button>
      </Box>
    )
  }

  return (
    <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
      {/* It gets the focus when a competition is opened, so that a screen reader says its
          name. Nothing can be done with it, so a frame would only look like a fault. */}
      <Typography variant="h4" component="h1" tabIndex={-1} sx={{ minWidth: 0, overflowWrap: 'anywhere', mr: 1, outline: 'none' }}>{competition.name}</Typography>
      {discipline && <DisciplineToggle value={discipline} onChange={changeDiscipline} disabled={busy} />}
      {discipline === 'ul' && <UlClassToggle isBrief value={competition.ulClass ?? DEFAULT_UL_CLASS} onChange={changeUlClass} disabled={busy} />}
      {/* Together, or a long name left the last one alone on a line of its own. */}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1, ml: { sm: 'auto' } }}>
        <Button data-action="save-file" size="small" startIcon={<ArchiveIcon />} onClick={onSaveFile} disabled={busy} sx={{ px: 1.5 }}>{t('competition.saveFile')}</Button>
        <Button data-action="rename" size="small" startIcon={<EditIcon />} onClick={() => setDraft(competition.name)} disabled={busy} sx={{ px: 1.5 }}>{t('competition.rename')}</Button>
        <Button size="small" color="error" startIcon={<DeleteIcon />} onClick={onDelete} disabled={busy} sx={{ px: 1.5 }}>{t('competition.deleteBtn')}</Button>
      </Box>
    </Box>
  )
}
