import { ToggleButton, ToggleButtonGroup } from '@mui/material'
import FlagIcon from '@mui/icons-material/OutlinedFlag'
import TargetIcon from '@mui/icons-material/TrackChanges'
import type { Discipline } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'

interface Props {
  value: Discipline
  onChange: (next: Discipline) => void
  disabled?: boolean
}

/** Rally or precision. The names of the disciplines are the same in both languages. */
export function DisciplineToggle({ value, onChange, disabled }: Props) {
  const { t } = useI18n()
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
      sx={{ bgcolor: 'background.paper', '& .MuiToggleButton-root': { textTransform: 'none', fontWeight: 600, px: 2, gap: 0.75 } }}
    >
      <ToggleButton value="rally"><FlagIcon fontSize="small" />{t('discipline.rally')}</ToggleButton>
      <ToggleButton value="precision"><TargetIcon fontSize="small" />{t('discipline.precision')}</ToggleButton>
    </ToggleButtonGroup>
  )
}
