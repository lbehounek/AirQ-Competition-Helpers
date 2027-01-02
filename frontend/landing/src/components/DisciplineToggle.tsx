import type { ReactElement } from 'react'
import { ToggleButton, ToggleButtonGroup } from '@mui/material'
import FlagIcon from '@mui/icons-material/OutlinedFlag'
import ParaglidingIcon from '@mui/icons-material/Paragliding'
import TargetIcon from '@mui/icons-material/TrackChanges'
import { OFFERED_DISCIPLINES, type Discipline } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  value: Discipline
  onChange: (next: Discipline) => void
  disabled?: boolean
}

/** One picture for each discipline, the same wherever it is named. */
export const DISCIPLINE_ICON: Readonly<Record<Discipline, ReactElement>> = {
  rally: <FlagIcon fontSize="small" />,
  precision: <TargetIcon fontSize="small" />,
  ul: <ParaglidingIcon fontSize="small" />,
}

/** Three names do not fit beside each other on a phone: there they stand under each other. */
const NARROW = '@media (max-width: 479.95px)'

/**
 * The discipline of a competition. Those that are offered, and the one the competition has
 * even when it is not offered yet, so that it is never shown with nothing pressed.
 */
export function DisciplineToggle({ value, onChange, disabled }: Props) {
  const { t } = useI18n()
  const choices = OFFERED_DISCIPLINES.includes(value) ? OFFERED_DISCIPLINES : [...OFFERED_DISCIPLINES, value]
  const isLong = choices.length > 2
  return (
    <ToggleButtonGroup
      value={value}
      exclusive
      size="small"
      color="primary"
      disabled={disabled}
      aria-label={t('competition.discipline')}
      // Clicking the pressed button reports null; one discipline is always set.
      onChange={(_e, next: Discipline | null) => { if (next) onChange(next) }}
      sx={{
        bgcolor: 'background.paper', '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 600, px: 2, gap: 0.75 },
        ...(isLong && {
          [NARROW]: {
            flexDirection: 'column', width: '100%',
            '& .MuiToggleButton-root': { justifyContent: 'flex-start', minHeight: 44 },
            // The group draws its frames for a row: under each other the inner ones are the upper and lower.
            '& .MuiToggleButtonGroup-grouped:not(:first-of-type)': { ml: 0, mt: '-1px', borderLeft: '1px solid', borderLeftColor: 'divider', borderTopLeftRadius: 0, borderTopRightRadius: 0 },
            '& .MuiToggleButtonGroup-grouped:first-of-type': { borderTopRightRadius: 4, borderBottomLeftRadius: 0 },
            '& .MuiToggleButtonGroup-grouped:last-of-type': { borderBottomLeftRadius: 4, borderBottomRightRadius: 4 },
            '& .MuiToggleButtonGroup-grouped:not(:last-of-type)': { borderBottomLeftRadius: 0, borderBottomRightRadius: 0 },
          },
        }),
      }}
    >
      {choices.map((discipline) => (
        <ToggleButton key={discipline} value={discipline}>{DISCIPLINE_ICON[discipline]}{t(`discipline.${discipline}`)}</ToggleButton>
      ))}
    </ToggleButtonGroup>
  )
}
