import { TOUCH, TOUCH_PX } from './deviceShape'

/** Size of every button in the tools row; the theme's own padding is meant for dialogs. */
export const toolButtonSx = { px: 1.5, py: 0.5, minHeight: 36, fontSize: 13, lineHeight: 1.4, [TOUCH]: { minHeight: TOUCH_PX } } as const

/**
 * Props of an ordinary button in the tools row: dark text in a grey outline, so
 * that the one filled button next to it (import) is the obvious place to start.
 */
export const TOOL_BUTTON = {
  variant: 'outlined',
  size: 'small',
  sx: {
    ...toolButtonSx,
    color: 'text.primary',
    borderColor: 'grey.300',
    '&:hover': { borderColor: 'primary.main', bgcolor: 'rgba(25,118,210,0.06)' },
  },
} as const
