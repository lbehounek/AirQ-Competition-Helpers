import type { ReactNode } from 'react'
import { Box, Button, CircularProgress, Divider, IconButton, Typography } from '@mui/material'
import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import FolderOpenIcon from '@mui/icons-material/FolderOpen'
import type { CompetitionMetadata } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  competition: CompetitionMetadata
  /** Second line, under the name. */
  detail: ReactNode
  /** A change is being stored; nothing can be started meanwhile. */
  busy: boolean
  /** This very competition is being opened. */
  opening?: boolean
  onOpen: () => void
  onDelete: () => void
}

/** One saved competition: what it is, and the way to open or delete it. */
export function CompetitionRow({ competition, detail, busy, opening = false, onOpen, onDelete }: Props) {
  const { t } = useI18n()
  const { id, name } = competition
  return (
    <Box data-competition={id}>
      <Divider />
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, py: 1 }}>
        <Box sx={{ flex: '1 1 180px', minWidth: 0 }}>
          <Typography sx={{ fontWeight: 600, color: 'text.primary', overflowWrap: 'anywhere' }}>{name}</Typography>
          <Typography variant="caption" component="p">{detail}</Typography>
        </Box>
        <Button
          size="small"
          startIcon={opening ? <CircularProgress size={16} color="inherit" /> : <FolderOpenIcon />}
          disabled={busy || opening}
          onClick={onOpen}
          aria-label={t('competition.olderOpenNamed', { name })}
          sx={{ px: 1.5 }}
        >
          {t(opening ? 'progress.opening' : 'competition.olderOpen')}
        </Button>
        <IconButton data-action="delete" color="error" disabled={busy || opening} onClick={onDelete} aria-label={t('competition.deleteNamed', { name })}>
          <DeleteIcon fontSize="small" />
        </IconButton>
      </Box>
    </Box>
  )
}
