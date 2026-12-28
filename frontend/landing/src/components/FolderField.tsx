import { useState } from 'react'
import { Alert, Box, Button, CircularProgress, FormLabel, IconButton, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import FolderIcon from '@mui/icons-material/Folder'
import { useI18n } from '../contexts/I18nContext'
import type { FolderPick } from '../services/platform'

interface Props {
  /** The chosen folder, or null: the competition does not need one. */
  value: string | null
  onChange: (folder: string | null) => void
  /** Opens the native window. */
  pick: (startIn: string | null, title: string) => Promise<FolderPick>
  /** Typed so far; goes into the title of the native window. */
  competitionName: string
  disabled: boolean
}

/**
 * The project folder of a new competition (Windows only). Every later save starts
 * in it. Choosing is a step of its own and never required: until 2026-12 the native
 * window opened by itself on Enter, and people had to close it to go on.
 */
export function FolderField({ value, onChange, pick, competitionName, disabled }: Props) {
  const { t } = useI18n()
  const [choosing, setChoosing] = useState(false)
  const [problem, setProblem] = useState<'rejected' | 'failed' | null>(null)

  /** A refused or cancelled choice leaves the folder chosen before. */
  const choose = async () => {
    setChoosing(true)
    setProblem(null)
    const name = competitionName.trim()
    const result = await pick(value, name ? t('folder.dialogTitle', { name }) : t('folder.dialogTitleNew'))
    setChoosing(false)
    if (result.status === 'picked') onChange(result.path)
    else if (result.status !== 'canceled') setProblem(result.status)
  }

  return (
    <Box data-field="folder" sx={{ display: 'grid', gap: 1 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
        <FormLabel>{t('folder.label')}</FormLabel>
        <Button
          size="small"
          variant="outlined"
          disabled={disabled || choosing}
          onClick={choose}
          startIcon={choosing ? <CircularProgress size={16} color="inherit" /> : <FolderIcon />}
        >
          {t(choosing ? 'folder.choosing' : value ? 'folder.change' : 'folder.choose')}
        </Button>
      </Box>
      {value ? (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <Typography variant="body2" data-folder-path sx={{ minWidth: 0, overflowWrap: 'anywhere' }}>{value}</Typography>
          <IconButton size="small" disabled={disabled || choosing} onClick={() => { onChange(null); setProblem(null) }} aria-label={t('folder.clear')} title={t('folder.clear')}>
            <CloseIcon fontSize="small" />
          </IconButton>
        </Box>
      ) : (
        <Typography variant="body2" color="text.secondary">{t('folder.hint')}</Typography>
      )}
      {problem && <Alert severity="warning" sx={{ overflowWrap: 'anywhere' }}>{t(`folder.${problem}`)}</Alert>}
    </Box>
  )
}
