import { SMALL_SCREEN, TOUCH, TOUCH_PX } from '../../components/deviceShape'

/** One column of the usual width beside a pin, the whole width in a sheet. */
export const WINDOW_BODY = { width: 288, display: 'flex', flexDirection: 'column', gap: 1.25, [SMALL_SCREEN]: { width: 'auto' } } as const

/** The row of buttons at the end of a window. The padding of the theme is meant for dialogs. */
export const WINDOW_BUTTONS = {
  display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: 1,
  '& .MuiButton-root': { px: 1.25, py: 0.5, minHeight: 34, fontSize: 13, [TOUCH]: { minHeight: TOUCH_PX } },
} as const
