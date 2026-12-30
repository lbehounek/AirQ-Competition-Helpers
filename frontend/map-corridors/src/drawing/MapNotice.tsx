import type { ReactNode } from 'react'
import { Alert, Box } from '@mui/material'

/**
 * Notices lie over a map, one above another: at its bottom above the credits, or at its top,
 * where the bottom belongs to something else.
 */
export function MapNotices({ place = 'bottom', children }: { place?: 'bottom' | 'top'; children: ReactNode }) {
  return (
    <Box sx={{
      position: 'absolute', left: 8, right: 8, ...(place === 'top' ? { top: { xs: 56, sm: 8 } } : { bottom: 44 }), // on a phone under the airspace button
      zIndex: 2, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 0.75,
      // Only the notices themselves catch clicks; between them it is still the map.
      pointerEvents: 'none', '& > *': { pointerEvents: 'auto' },
    }}>
      {children}
    </Box>
  )
}

/** One notice on a map, small enough for a phone. With `onClose` it can be closed, otherwise it lasts. */
export function MapNotice({ severity, action, onClose, children }: { severity: 'info' | 'warning' | 'error'; action?: ReactNode; onClose?: () => void; children: ReactNode }) {
  return (
    <Alert
      severity={severity} onClose={onClose}
      sx={{ py: 0, px: 1, maxWidth: 460, boxShadow: 2, alignItems: 'center', '& .MuiAlert-icon': { mr: 1, py: 0.5 }, '& .MuiAlert-message': { py: 0.5, fontSize: 13, lineHeight: 1.35 }, '& .MuiAlert-action': { pt: 0, pl: 1, mr: 0 } }}
    >
      {children}{action && <Box sx={{ mt: 0.25 }}>{action}</Box>}
    </Alert>
  )
}
