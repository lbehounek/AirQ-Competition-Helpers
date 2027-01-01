import { Box } from '@mui/material'
import { ALL_PHOTO_LABELS, type PhotoLabel } from '@airq/shared-discipline'
import { useI18n } from '../contexts/I18nContext'
import { TOUCH, TOUCH_PX } from './deviceShape'

/**
 * What a click on a letter does. A letter another photo holds cannot be taken. The own one
 * stays clickable, because that is how the photo gives it up.
 */
export function labelButtonState(input: {
  thisLabel: string
  currentLabel: string | undefined
  usedLabels: readonly string[]
}): { disabled: boolean; isCurrent: boolean; intent: 'set' | 'clear' | 'noop' } {
  const isCurrent = input.currentLabel === input.thisLabel
  const used = input.usedLabels.includes(input.thisLabel)
  const disabled = used && !isCurrent
  if (disabled) return { disabled: true, isCurrent, intent: 'noop' }
  return { disabled: false, isCurrent, intent: isCurrent ? 'clear' : 'set' }
}

interface LetterPickerProps {
  label?: PhotoLabel
  /** Letters, or numbers in precision flying. */
  available?: readonly PhotoLabel[]
  used?: readonly string[]
  onChange: (label: PhotoLabel) => void
  onClear: () => void
}

/** The letters of the answer sheet, for a photo and for a point placed by hand alike. */
export function LetterPicker({ label, available = ALL_PHOTO_LABELS, used = [], onChange, onClear }: LetterPickerProps) {
  const { t } = useI18n()
  return (
    <Box sx={{
      display: 'grid', gridTemplateColumns: 'repeat(10, 1fr)', gap: 0.5,
      [TOUCH]: { gridTemplateColumns: `repeat(auto-fill, minmax(${TOUCH_PX}px, 1fr))` },
    }}>
      {available.map((letter) => {
        const { disabled, isCurrent, intent } = labelButtonState({ thisLabel: letter, currentLabel: label, usedLabels: used })
        return (
          <Box
            key={letter} component="button" type="button" disabled={disabled} aria-pressed={isCurrent}
            title={disabled ? t('photo.popup.labelUsed') : `${t('photo.popup.labelSet')} ${letter}`}
            onClick={() => (intent === 'clear' ? onClear() : onChange(letter))}
            sx={{
              minWidth: 0, minHeight: 26, p: 0, border: '1px solid', borderRadius: 1, font: 'inherit', fontWeight: 600, fontSize: 13, cursor: 'pointer',
              // Yellow like the pin of a photo with a letter.
              borderColor: isCurrent ? '#a16207' : '#cbd5e1', bgcolor: isCurrent ? '#facc15' : '#fff', color: '#111827',
              '&:hover:not(:disabled)': { borderColor: 'primary.main' },
              '&:disabled': { color: '#9ca3af', bgcolor: '#f3f4f6', cursor: 'not-allowed' },
              [TOUCH]: { minHeight: TOUCH_PX, fontSize: 16 },
            }}
          >{letter}</Box>
        )
      })}
    </Box>
  )
}
