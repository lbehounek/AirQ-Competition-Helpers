import { useRef } from 'react'
import { Box, ButtonBase, Popover } from '@mui/material'
import ExpandMoreIcon from '@mui/icons-material/ExpandMore'
import SaveIcon from '@mui/icons-material/Save'
import { shownKeys } from '../../utils/saveKey'
import { CRAMPED, FINGER_PX, NARROW, TOUCH, WIDE } from '../layout'
import { useTexts } from '../texts'
import { SaveMenu, type SaveMenuProps } from './SaveMenu'

interface Props extends Omit<SaveMenuProps, 'onClose'> {
  /** The drawing differs from every variant, so saving it would do something. */
  hasChange: boolean
  /** The menu is open; with `name` the field for the name of a new variant has the focus. */
  open: 'menu' | 'name' | null
  onOpen: (at: 'menu' | 'name' | null) => void
  /** The button itself: saves at once what can be saved without asking. */
  onSave: () => void
  /** Only one button, which opens the menu: the phone has no room for an arrow a finger would hit. */
  isNarrow: boolean
  disabled: boolean
}

const partSx = {
  display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 0.75, minHeight: 36, fontSize: 13.5, fontWeight: 600, color: 'primary.dark', '& svg': { fontSize: 21 }, '&:hover': { bgcolor: 'rgba(25,118,210,0.08)' },
  '&.Mui-focusVisible': { outline: '3px solid', outlineColor: 'primary.dark', outlineOffset: '-2px' }, '&.Mui-disabled': { color: '#6B7280' }, [TOUCH]: { minHeight: FINGER_PX },
} as const

/** "Uložit ▾" at the beginning of the bar. Outlined in blue while there is something to save. */
export function SaveTool({ hasChange, open, onOpen, onSave, isNarrow, disabled, ...menu }: Props) {
  const { t } = useTexts()
  const box = useRef<HTMLDivElement>(null)
  return (
    <Box ref={box} sx={{ flexShrink: 0, alignSelf: 'center', display: 'flex', borderRadius: 1, border: 1, borderColor: hasChange ? 'primary.main' : 'grey.400', overflow: 'hidden', bgcolor: '#fff', [NARROW]: { mr: 0.5 } }}>
      <ButtonBase
        data-tour="draw-save" disabled={disabled} title={shownKeys('Ctrl+S')} aria-keyshortcuts="Control+S Meta+S" {...(isNarrow && { 'aria-haspopup': 'dialog', 'aria-expanded': open !== null })}
        onClick={isNarrow ? () => onOpen('menu') : onSave} sx={{ ...partSx, px: 1, [WIDE]: { px: 1.25 }, [CRAMPED]: { px: 0.5 }, [NARROW]: { px: 1.25, fontSize: 14 } }}
      >
        <SaveIcon />{t('save.button')}
      </ButtonBase>
      {!isNarrow && (
        <ButtonBase
          disabled={disabled} aria-label={t('save.more')} title={t('save.more')} aria-haspopup="dialog" aria-expanded={open !== null} onClick={() => onOpen('menu')}
          sx={{ ...partSx, width: 28, borderLeft: 1, borderColor: hasChange ? 'primary.main' : 'grey.400', [TOUCH]: { minHeight: FINGER_PX, width: FINGER_PX } }}
        ><ExpandMoreIcon /></ButtonBase>
      )}
      <Popover
        // Under the button at every width. On a phone that is the upper half, where the keyboard does not reach.
        open={open !== null} anchorEl={() => box.current} onClose={() => onOpen(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }} marginThreshold={8}
        // While it fades away it still covers the screen, and under load that took over a second:
        // a click on the map right after the name of a variant was lost (2027-01-02).
        sx={{ pointerEvents: open === null ? 'none' : undefined }}
        slotProps={{ paper: { role: 'dialog', 'aria-label': t('save.more'), sx: { mt: 0.5, width: 340, maxWidth: 'calc(100vw - 16px)' } } }}
      >
        <SaveMenu {...menu} isNaming={open === 'name'} onClose={() => onOpen(null)} />
      </Popover>
    </Box>
  )
}
