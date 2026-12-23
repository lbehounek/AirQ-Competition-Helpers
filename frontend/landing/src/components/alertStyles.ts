/**
 * `sx` for an MUI Alert that carries buttons in its `action` slot.
 *
 * On a phone the buttons go below the text; next to it, the text would be
 * squeezed into a column one word wide (76 px at a 320 px screen, 2026-12-23).
 */
export const alertWithButtonsSx = {
  borderRadius: 2,
  alignItems: 'center',
  flexWrap: { xs: 'wrap', sm: 'nowrap' },
  '& .MuiAlert-message': { flex: '1 1 0' },
  '& .MuiAlert-action': {
    flexBasis: { xs: '100%', sm: 'auto' },
    justifyContent: 'flex-end',
  },
} as const
