import { useId, type ReactElement, type ReactNode } from 'react'
import { Box, IconButton, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import { CRAMPED, FINGER_BUTTONS } from '../layout'

/**
 * What lies over the list of the course: a head that stays, a middle that scrolls and a foot
 * that stays. On a phone the foot scrolls as well, or only two lines would be left of the
 * middle. No `dialog`: the map beside it goes on, and with that role the keys for undo and
 * saving would belong to the window.
 */
export function PanelFrame({ icon, title, closeLabel, onClose, foot, children }: { icon: ReactElement; title: string; closeLabel: string; onClose: () => void; foot?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <Box role="region" aria-labelledby={id} sx={{ height: '100%', display: 'flex', flexDirection: 'column', '& .MuiButton-root': { minHeight: 34, py: 0.25, px: 1.5 }, [CRAMPED]: { overflowY: 'auto' }, ...FINGER_BUTTONS }}>
      <Box sx={{ flexShrink: 0, display: 'flex', alignItems: 'center', gap: 1, pl: 1.5, pr: 0.75, py: 0.5, color: 'text.primary', bgcolor: '#fff', [CRAMPED]: { position: 'sticky', top: 0, zIndex: 1 } }}>
        {icon}
        <Typography id={id} component="h2" sx={{ flex: 1, minWidth: 0, fontWeight: 600, color: 'inherit' }}>{title}</Typography>
        <IconButton autoFocus size="small" aria-label={closeLabel} title={closeLabel} onClick={onClose}><CloseIcon fontSize="small" /></IconButton>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflowY: 'auto', px: 1.5, pb: 1, [CRAMPED]: { flex: 'none', overflowY: 'visible' } }}>{children}</Box>
      {foot && <Box sx={{ flexShrink: 0, px: 1.5, py: 1, borderTop: 1, borderColor: 'grey.300', bgcolor: '#fff' }}>{foot}</Box>}
    </Box>
  )
}
