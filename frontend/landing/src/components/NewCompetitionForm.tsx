import { useState, type FormEvent } from 'react'
import { Box, Button, CircularProgress, FormLabel, Paper, TextField, Typography } from '@mui/material'
import ArrowForwardIcon from '@mui/icons-material/ArrowForward'
import CloseIcon from '@mui/icons-material/Close'
import { DEFAULT_UL_CLASS, MAX_NAME_LENGTH, type Discipline, type UlClass } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'
import { platform } from '../services/platform'
import { DisciplineToggle } from './DisciplineToggle'
import { FolderField } from './FolderField'
import { UlClassToggle } from './UlClassToggle'

interface Props {
  /** Name of the competition open until now; null on the first visit. */
  replaces: string | null
  /** Creates the competition and opens the map. Resolves to false when it failed. */
  onCreate: (name: string, discipline: Discipline, folder?: string, ulClass?: UlClass) => Promise<boolean>
  /** Missing on the first visit, when there is nothing to go back to. */
  onCancel?: () => void
}

/** Name and discipline of a new competition: all that is needed to start. Windows adds a folder. */
export function NewCompetitionForm({ replaces, onCreate, onCancel }: Props) {
  const { t } = useI18n()
  const [name, setName] = useState('')
  const [discipline, setDiscipline] = useState<Discipline>('rally')
  // B and C is what most competitions fly, so it is the one already chosen.
  const [ulClass, setUlClass] = useState<UlClass>(DEFAULT_UL_CLASS)
  const [folder, setFolder] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (busy || !name.trim()) return
    setBusy(true)
    // After success the page is being left, so the button stays busy until then.
    if (!(await onCreate(name.trim(), discipline, folder ?? undefined, discipline === 'ul' ? ulClass : undefined))) setBusy(false)
  }

  return (
    <Paper component="form" variant="outlined" onSubmit={submit} sx={{ p: { xs: 2, sm: 4 }, width: '100%', maxWidth: 520, mx: 'auto', display: 'grid', gap: 2.5 }}>
      <Typography variant="h5" component="h2">{t('competition.newTitle')}</Typography>
      <TextField
        autoFocus
        fullWidth
        label={t('competition.name')}
        placeholder={t('competition.namePlaceholder')}
        value={name}
        disabled={busy}
        onChange={(e) => setName(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Escape' && !busy) onCancel?.() }}
        slotProps={{ htmlInput: { maxLength: MAX_NAME_LENGTH } }}
      />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
        <FormLabel>{t('competition.discipline')}</FormLabel>
        <DisciplineToggle value={discipline} onChange={setDiscipline} disabled={busy} />
      </Box>
      {discipline === 'ul' && <UlClassToggle value={ulClass} onChange={setUlClass} disabled={busy} />}
      {platform.pickFolder && (
        <FolderField value={folder} onChange={setFolder} pick={platform.pickFolder} competitionName={name} disabled={busy} />
      )}
      {replaces && (
        <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{t('competition.newKeepsOld', { name: replaces })}</Typography>
      )}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1.5 }}>
        <Button
          type="submit"
          variant="contained"
          disabled={busy || !name.trim()}
          startIcon={busy ? <CircularProgress size={18} color="inherit" /> : <ArrowForwardIcon />}
        >
          {t(busy ? 'competition.starting' : 'competition.start')}
        </Button>
        {onCancel && (
          <Button startIcon={<CloseIcon />} onClick={onCancel} disabled={busy}>{t('competition.cancelDelete')}</Button>
        )}
      </Box>
    </Paper>
  )
}
