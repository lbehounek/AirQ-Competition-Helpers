/**
 * For a box that lays out the messages inside it by itself: takes a `Snackbar` out of its
 * fixed place in the window. Two classes, to win over the Snackbar's own position.
 */
export const MESSAGES_IN_FLOW = {
  '&& .MuiSnackbar-root': { position: 'static', transform: 'none', maxWidth: '100%', pointerEvents: 'auto' },
} as const;
