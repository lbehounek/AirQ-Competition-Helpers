import { useState } from 'react'
import { Box, IconButton, InputAdornment, Paper, TextField, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import HistoryIcon from '@mui/icons-material/History'
import SearchIcon from '@mui/icons-material/Search'
import { lastChangeMs, type CompetitionMetadata } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'
import { CompetitionRow } from './CompetitionRow'

interface Props {
  competitions: CompetitionMetadata[]
  /** A change is being stored; nothing can be started meanwhile. */
  busy: boolean
  /** Settles once the competition is open, or could not be. */
  onOpen: (id: string) => Promise<unknown>
  onDelete: (competition: CompetitionMetadata) => void
}

/** Up to this many the eye is faster than typing. */
const MAX_WITHOUT_SEARCH = 8

/** For comparing: without capitals and accents, so that "plzen" finds "Plzeň". */
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

/**
 * The library of the Windows app: every competition besides the open one, last
 * changed first. In sight from the start, unlike `OlderCompetitions` on the web,
 * because on Windows people keep their competitions and come back to them.
 */
export function CompetitionLibrary({ competitions, busy, onOpen, onDelete }: Props) {
  const { t, locale } = useI18n()
  const [query, setQuery] = useState('')
  const [openingId, setOpeningId] = useState<string | null>(null)
  if (competitions.length === 0) return null

  const searchable = competitions.length > MAX_WITHOUT_SEARCH
  // Ignored once the field is gone: after deletions it could hide what is left.
  const wanted = searchable ? plain(query.trim()) : ''
  const shown = competitions
    .filter((c) => plain(c.name).includes(wanted))
    .sort((a, b) => (lastChangeMs(b) ?? 0) - (lastChangeMs(a) ?? 0))

  /** When it was changed and how many photos it has; an unreadable date is left out. */
  const detail = (c: CompetitionMetadata) => {
    const changed = lastChangeMs(c)
    const date = changed === null ? null : new Date(changed).toLocaleDateString(locale === 'cz' ? 'cs-CZ' : 'en-GB')
    return [
      ...(date ? [t('competition.changed', { date })] : []),
      t('competition.photos', { count: c.photoCount }),
    ].join(' · ')
  }

  const open = async (id: string) => {
    setOpeningId(id)
    await onOpen(id)
    setOpeningId(null)
  }

  return (
    <Paper variant="outlined" component="section" data-library aria-labelledby="library-title" sx={{ px: 2, pt: 1.5, pb: 0.5 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5, pb: 1.5 }}>
        <Typography id="library-title" component="h2" sx={{ display: 'flex', alignItems: 'center', gap: 1, fontWeight: 600, flex: '1 1 200px' }}>
          <HistoryIcon fontSize="small" />
          {t('competition.older', { count: competitions.length })}
        </Typography>
        {searchable && (
          <TextField
            size="small"
            label={t('library.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Escape') setQuery('') }}
            slotProps={{
              input: {
                startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment>,
                endAdornment: query && (
                  <InputAdornment position="end">
                    <IconButton size="small" edge="end" onClick={() => setQuery('')} aria-label={t('library.clear')}>
                      <CloseIcon fontSize="small" />
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
            sx={{ flex: '0 1 280px', minWidth: 0 }}
          />
        )}
      </Box>
      {shown.length === 0 && <Typography role="status" sx={{ pb: 1.5 }}>{t('library.noMatch')}</Typography>}
      {shown.map((c) => (
        <CompetitionRow
          key={c.id}
          competition={c}
          detail={detail(c)}
          busy={busy || openingId !== null}
          opening={openingId === c.id}
          onOpen={() => open(c.id)}
          onDelete={() => onDelete(c)}
        />
      ))}
    </Paper>
  )
}
