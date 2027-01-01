import type { Ref } from 'react'
import { Box, Button, ButtonBase } from '@mui/material'
import BookmarksIcon from '@mui/icons-material/BookmarksOutlined'
import CompareArrowsIcon from '@mui/icons-material/CompareArrows'
import EditedIcon from '@mui/icons-material/FiberManualRecord'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import type { VariantOnScreen } from '../../variants/onScreen'
import { CRAMPED, FINGER_PX, TOUCH, WIDE } from '../layout'
import { useTexts } from '../texts'

/** The mark of a drawing that is not as it was saved. The same colour wherever it is. */
export const EDITED_COLOR = '#B45309'

interface ChipProps {
  ref?: Ref<HTMLButtonElement>
  /** The variant on screen, null for none. */
  on: VariantOnScreen | null
  /** Something is wrong with the variants, and the list says what. */
  hasProblem: boolean
  /** The list is open. */
  isOpen: boolean
  onClick: () => void
}

/** Which variant is on the screen, and the way to all of them. On a phone a dot says that it was edited. */
export function VariantChip({ ref, on, hasProblem, isOpen, onClick }: ChipProps) {
  const { t } = useTexts()
  const name = on?.variant.name
  const label = name === undefined ? t('variant.title') : t(on?.isEdited ? 'variant.chipEdited' : 'variant.chipNamed', { name })
  return (
    <ButtonBase
      ref={ref} aria-label={label} title={label} aria-expanded={isOpen} onClick={onClick}
      sx={{
        flex: '0 1 auto', minWidth: 0, height: 34, px: 1.25, gap: 0.75, borderRadius: 17, border: 1, borderColor: 'primary.main', bgcolor: isOpen ? '#EBF5FF' : '#fff', color: 'primary.dark', fontSize: 13.5, fontWeight: 600,
        '& svg': { fontSize: 18, flexShrink: 0 }, '&:hover': { bgcolor: '#EBF5FF' },
        '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.main', outlineOffset: '1px' }, [TOUCH]: { height: FINGER_PX, borderRadius: FINGER_PX / 2 },
      }}
    >
      {hasProblem ? <WarningAmberIcon sx={{ color: 'warning.dark' }} /> : <BookmarksIcon />}
      <Box component="span" sx={{ minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{name ?? t('variant.chip')}</Box>
      {on?.isEdited && <EditedIcon data-testid="edited-dot" sx={{ fontSize: '11px !important', color: EDITED_COLOR }} />}
      <ExpandMoreIcon />
    </ButtonBase>
  )
}

/** The strip over the list of the course, where there is room for the words: the variant, "upraveno", and comparing. */
export function VariantStrip({ onCompare, ...chip }: ChipProps & { /** Missing while there is nothing to compare with. */ onCompare?: () => void }) {
  const { t } = useTexts()
  return (
    <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1, px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'grey.300', bgcolor: '#fff' }}>
      <VariantChip {...chip} />
      {/* Beside a narrow map it would cost the name its end; the dot in the chip says the same. */}
      {chip.on?.isEdited && <Box component="span" sx={{ display: 'none', [WIDE]: { display: 'inline' }, flexShrink: 0, fontSize: 13, fontWeight: 600, color: EDITED_COLOR }}>{t('variant.edited')}</Box>}
      <Box sx={{ flex: 1 }} />
      {onCompare && (
        <Button
          size="small" variant="outlined" color="inherit" aria-label={t('variant.compare')} title={t('variant.compare')} onClick={onCompare}
          sx={{
            flexShrink: 0, gap: 1, minHeight: 34, minWidth: 0, py: 0.25, px: 1.25, borderColor: 'grey.300', '& svg': { fontSize: 18 }, [TOUCH]: { minHeight: FINGER_PX, minWidth: FINGER_PX },
            // Beside the map of a phone held sideways the word would leave one letter of the name.
            [CRAMPED]: { '& [data-word]': { display: 'none' } },
          }}
        ><CompareArrowsIcon /><Box component="span" data-word>{t('variant.compare')}</Box></Button>
      )}
    </Box>
  )
}
