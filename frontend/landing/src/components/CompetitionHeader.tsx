import { useState, type FormEvent } from 'react'
import { Box, Button, CircularProgress, TextField, Typography } from '@mui/material'
import CheckIcon from '@mui/icons-material/Check'
import CloseIcon from '@mui/icons-material/Close'
import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import EditIcon from '@mui/icons-material/EditOutlined'
import { MAX_NAME_LENGTH, type CompetitionMetadata, type Discipline } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'
import { useNextFocus } from '../useNextFocus'
import { DisciplineToggle } from './DisciplineToggle'

interface Props {
  competition: CompetitionMetadata
  discipline: Discipline
  /** Resolves to false when the name was not stored; the typed text then stays. */
  onRename: (name: string) => Promise<boolean>
  onDiscipline: (next: Discipline) => Promise<void>
  onDelete: () => void
}

/** Name, discipline and removal of the open competition. The only place to change them. */
export function CompetitionHeader({ competition, discipline, onRename, onDiscipline, onDelete }: Props) {
  const { t } = useI18n()
  /** The text being edited; null while the name is only shown. */
  const [draft, setDraft] = useState<string | null>(null)
  /** The name was edited, so the focus belongs back on the button that started it. */
  const [edited, setEdited] = useState(false)
  const [busy, setBusy] = useState(false)
  const focusNext = useNextFocus()

  /** Back to the plain name, with the focus where it was before the edit. */
  const stopEditing = () => { setDraft(null); setEdited(true) }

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
    focusNext(() => document.querySelector<HTMLElement>('main [aria-pressed="true"]'))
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
      <Typography variant="h4" component="h1" tabIndex={-1} sx={{ minWidth: 0, overflowWrap: 'anywhere', mr: 1 }}>{competition.name}</Typography>
      <DisciplineToggle value={discipline} onChange={changeDiscipline} disabled={busy} />
      <Box sx={{ flexGrow: 1 }} />
      <Button autoFocus={edited} size="small" startIcon={<EditIcon />} onClick={() => setDraft(competition.name)} disabled={busy} sx={{ px: 1.5 }}>{t('competition.rename')}</Button>
      <Button size="small" color="error" startIcon={<DeleteIcon />} onClick={onDelete} disabled={busy} sx={{ px: 1.5 }}>{t('competition.deleteBtn')}</Button>
    </Box>
  )
}
