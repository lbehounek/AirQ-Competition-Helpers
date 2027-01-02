import { useState } from 'react'
import { InputAdornment, TextField } from '@mui/material'
import SpeedIcon from '@mui/icons-material/Speed'
import { unitsOf } from '@airq/shared-discipline'
import { useCompetitionKind } from '../contexts/competitionKind'
import { TOUCH } from './layout'
import { speedOf } from './legNumbers'
import { useTexts } from './texts'

/**
 * The ground speed the times are computed with. Empty means no times; what makes no sense
 * says what does, and until then there are no times either, never those of the speed before.
 */
export function SpeedField({ speed, onChange }: { speed: number | null; onChange: (speed: number | null) => void }) {
  const { t, number } = useTexts(), { discipline } = useCompetitionKind(), { speed: unit, speedLimits } = unitsOf(discipline)
  // Kept as typed, or "8" on the way to "85" would be taken away under the fingers.
  const [typed, setTyped] = useState(() => (speed === null ? '' : number(speed)))
  const isWrong = typed.trim() !== '' && speedOf(typed, discipline) === null
  return (
    <TextField
      size="small" label={t('list.speed')} value={typed} error={isWrong} helperText={isWrong ? t('list.speedRange', { ...speedLimits, unit }) : undefined}
      onChange={({ target: { value } }) => { setTyped(value); onChange(speedOf(value, discipline)) }}
      slotProps={{
        htmlInput: { inputMode: 'decimal', autoComplete: 'off', maxLength: 6 },
        input: { startAdornment: <InputAdornment position="start"><SpeedIcon fontSize="small" /></InputAdornment>, endAdornment: <InputAdornment position="end">{unit}</InputAdornment> },
        inputLabel: { shrink: true },
      }}
      // At less than 16 px an iPhone zooms the whole page in when the field is tapped.
      sx={{ width: 132, '& .MuiInputBase-input': { fontSize: 14, py: 0.75, [TOUCH]: { fontSize: 16, py: 1.25 } }, '& .MuiInputBase-root': { px: 1 }, '& .MuiFormHelperText-root': { mx: 0 } }}
    />
  )
}
