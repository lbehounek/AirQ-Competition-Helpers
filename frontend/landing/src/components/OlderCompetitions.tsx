import { Accordion, AccordionDetails, AccordionSummary, Box, Button, Divider, IconButton, Typography } from '@mui/material'
import DeleteIcon from '@mui/icons-material/DeleteOutlined'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import FolderOpenIcon from '@mui/icons-material/FolderOpen'
import HistoryIcon from '@mui/icons-material/History'
import type { CompetitionMetadata } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  /** With their real last change, see `landingStorage.withRealDates`. */
  competitions: CompetitionMetadata[]
  /** A change is being stored; nothing can be started meanwhile. */
  busy: boolean
  /** True while there is no open competition: the list is then the way on. */
  defaultExpanded: boolean
  onOpen: (id: string) => void
  onDelete: (competition: CompetitionMetadata) => void
}

/**
 * Everything saved in this browser besides the open competition, last changed
 * first. The web is for one competition at a time, but what an earlier version
 * stored must stay reachable: nothing is deleted without being asked for.
 */
export function OlderCompetitions({ competitions, busy, defaultExpanded, onOpen, onDelete }: Props) {
  const { t, locale } = useI18n()
  if (competitions.length === 0) return null
  const date = (iso: string) => new Date(iso).toLocaleDateString(locale === 'cz' ? 'cs-CZ' : 'en-GB')
  const sorted = [...competitions].sort((a, b) => Date.parse(b.lastModified) - Date.parse(a.lastModified))

  return (
    <Accordion variant="outlined" disableGutters defaultExpanded={defaultExpanded} sx={{ '&::before': { display: 'none' } }}>
      <AccordionSummary expandIcon={<ExpandMoreIcon />}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, color: 'text.secondary', fontWeight: 600 }}>
          <HistoryIcon fontSize="small" />
          {t('competition.older', { count: competitions.length })}
        </Box>
      </AccordionSummary>
      <AccordionDetails sx={{ pt: 0 }}>
        {sorted.map((c) => (
          <Box key={c.id} data-competition={c.id}>
            <Divider />
            <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1, py: 1 }}>
              <Box sx={{ flex: '1 1 180px', minWidth: 0 }}>
                <Typography sx={{ fontWeight: 600, color: 'text.primary', overflowWrap: 'anywhere' }}>{c.name}</Typography>
                <Typography variant="caption">{t('competition.changed', { date: date(c.lastModified) })}</Typography>
              </Box>
              <Button size="small" startIcon={<FolderOpenIcon />} disabled={busy} onClick={() => onOpen(c.id)} aria-label={t('competition.olderOpenNamed', { name: c.name })} sx={{ px: 1.5 }}>
                {t('competition.olderOpen')}
              </Button>
              <IconButton color="error" disabled={busy} onClick={() => onDelete(c)} aria-label={t('competition.deleteNamed', { name: c.name })}>
                <DeleteIcon fontSize="small" />
              </IconButton>
            </Box>
          </Box>
        ))}
      </AccordionDetails>
    </Accordion>
  )
}
