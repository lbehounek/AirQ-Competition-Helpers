import type { ReactNode } from 'react';
import { Box } from '@mui/material';

/**
 * For a box that lays out the messages inside it by itself: takes a `Snackbar` out of its
 * fixed place in the window. Two classes, to win over the Snackbar's own position.
 */
export const MESSAGES_IN_FLOW = {
  '&& .MuiSnackbar-root': { position: 'static', transform: 'none', maxWidth: '100%', pointerEvents: 'auto' },
} as const;

/**
 * Keeps the messages at the bottom above each other. Each `Snackbar` is fixed to the same
 * place, so two at once lay one over the other: what was not added by a drop, and the
 * undo of the next step (2026-12-31).
 *
 * The box itself lets the mouse through, only the messages take it.
 */
export function MessageStack({ children }: { children: ReactNode }) {
  return (
    <Box
      data-testid="message-stack"
      data-print-hide="true"
      sx={{
        position: 'fixed', zIndex: 'snackbar', left: 8, right: 8, bottom: { xs: 8, sm: 24 }, pointerEvents: 'none',
        display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 1,
        ...MESSAGES_IN_FLOW,
      }}
    >
      {children}
    </Box>
  );
}
