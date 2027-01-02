import type { ReactNode } from 'react'
import { Accordion, AccordionDetails, AccordionSummary, Box } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import HistoryIcon from '@mui/icons-material/History'
import { lastChangeMs, type CompetitionMetadata } from '@airq/competitions'
import { changedText } from '../competitionDetail'
import { useI18n } from '../contexts/I18nContext'
import { useOpening } from '../useOpening'
import { CompetitionRow } from './CompetitionRow'

interface Props {
  /** With their real last change, see `landingStorage.withRealDates`. */
  competitions: CompetitionMetadata[]
  /** A change is being stored; nothing can be started meanwhile. */
  busy: boolean
  /** True while there is no open competition: the list is then the way on. */
  defaultExpanded: boolean
  /** Settles once the competition is open, or could not be. */
  onOpen: (id: string) => Promise<unknown>
  onSaveFile: (competition: CompetitionMetadata) => void
  onDelete: (competition: CompetitionMetadata) => void
  /** The state of the backup of one competition, shown under its row. */
  statusOf?: (id: string) => ReactNode
}

/**
 * Everything saved in this browser besides the open competition, last changed
 * first. The web is for one competition at a time, but what an earlier version
 * stored must stay reachable: nothing is deleted without being asked for. The
 * Windows app keeps a library instead, see `CompetitionLibrary`.
 */
export function OlderCompetitions({ competitions, busy, defaultExpanded, onOpen, onSaveFile, onDelete, statusOf }: Props) {
  const { t, locale } = useI18n()
  const { openingId, open } = useOpening(onOpen)
  if (competitions.length === 0) return null
  const sorted = [...competitions].sort((a, b) => (lastChangeMs(b) ?? 0) - (lastChangeMs(a) ?? 0))

  return (
    // Corners as on the cards around it. `square`, or the first and last item get their own.
    <Accordion square variant="outlined" disableGutters defaultExpanded={defaultExpanded} sx={{ borderRadius: 3, overflow: 'hidden', '&::before': { display: 'none' } }}>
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
            detail={changedText(t, locale, c)}
            busy={busy || openingId !== null}
            opening={openingId === c.id}
            onOpen={() => open(c.id)}
            onSaveFile={() => onSaveFile(c)}
            onDelete={() => onDelete(c)}
          status={statusOf?.(c.id)}
          />
        ))}
      </AccordionDetails>
    </Accordion>
  )
}
