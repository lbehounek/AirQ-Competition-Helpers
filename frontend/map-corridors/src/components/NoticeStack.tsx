import { Fragment, useState } from 'react'
import { Alert, Box, Button } from '@mui/material'
import { ExpandLess, ExpandMore } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import { TOUCH, TOUCH_PX } from './deviceShape'
import { byWeight, type Notice } from './notices'

interface Props {
  notices: readonly Notice[]
  /** The room is low: only one line stays, with a button that shows the rest. */
  isLow: boolean
  /** The opened list lies over what is below instead of pushing it away. */
  isOver?: boolean
}

/**
 * All the messages about a map, one under another. Where the room is low they fold into one
 * line: on a phone of 320 x 568 two whole messages left nothing of the map (2026-12-31).
 */
export function NoticeStack({ notices, isLow, isOver }: Props) {
  if (!notices.length) return null
  // A wait that is alone has nothing more to show, and it goes away by itself.
  if (!isLow || (notices.length === 1 && notices[0].isWait)) return notices.map(({ id, node }) => <Fragment key={id}>{node}</Fragment>)
  return <FoldedNotices notices={notices} isOver={isOver} />
}

/** One line with the most important message, and all of them on demand. */
function FoldedNotices({ notices, isOver = false }: Omit<Props, 'isLow'>) {
  const { t } = useI18n()
  const [isOpen, setOpen] = useState(false)
  const sorted = byWeight(notices), [first] = sorted
  const count = notices.length > 1 ? ` (${notices.length})` : ''
  return (
    <Box sx={{ position: 'relative', width: '100%', minHeight: 0, display: 'flex', flexDirection: 'column', flexShrink: isOver ? 0 : 1 }} data-testid="notice-stack">
      <Alert
        severity={first.severity} icon={isOpen ? undefined : first.icon}
        sx={{
          flexShrink: 0, py: 0, px: 1, alignItems: 'center', ...(isOver ? { borderRadius: 0 } : { boxShadow: 2 }),
          '& .MuiAlert-icon': { mr: 1, py: 0.5 },
          '& .MuiAlert-message': { flex: 1, minWidth: 0, py: 0.5, fontSize: 13, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' },
          '& .MuiAlert-action': { pt: 0, pl: 1, mr: 0, alignItems: 'center' },
        }}
        action={(
          <Button size="small" color="inherit" aria-expanded={isOpen} startIcon={isOpen ? <ExpandLess /> : <ExpandMore />} onClick={() => setOpen(!isOpen)} sx={{ whiteSpace: 'nowrap', minHeight: 40, [TOUCH]: { minHeight: TOUCH_PX } }}>
            {t(isOpen ? 'notices.hide' : 'notices.show')}{!isOpen && count}
          </Button>
        )}
      >
        {isOpen ? `${t('notices.title')}${count}` : first.text}
      </Alert>
      {isOpen && (
        <Box sx={{
          // Over the photo list and the photos without GPS (25): held sideways they hid the buttons in it (2026-12-31).
          overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: isOver ? 0 : 0.75, '& > *': { flexShrink: 0, maxWidth: 'none' },
          ...(isOver ? { position: 'absolute', top: '100%', left: 0, right: 0, zIndex: 28, maxHeight: '40vh', boxShadow: 4, bgcolor: '#fff' } : { mt: 0.75, minHeight: 0 }),
        }}>
          {sorted.map(({ id, node }) => <Fragment key={id}>{node}</Fragment>)}
        </Box>
      )}
    </Box>
  )
}
