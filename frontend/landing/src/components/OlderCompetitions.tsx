import { Accordion, AccordionDetails, AccordionSummary, Box } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import HistoryIcon from '@mui/icons-material/History'
import type { CompetitionMetadata } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'
import { CompetitionRow } from './CompetitionRow'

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
 * stored must stay reachable: nothing is deleted without being asked for. The
 * Windows app keeps a library instead, see `CompetitionLibrary`.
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
          <CompetitionRow
            key={c.id}
            competition={c}
            detail={t('competition.changed', { date: date(c.lastModified) })}
            busy={busy}
            onOpen={() => onOpen(c.id)}
            onDelete={() => onDelete(c)}
          />
        ))}
      </AccordionDetails>
    </Accordion>
  )
}
