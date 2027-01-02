import { useEffect, useRef, useState, type ReactElement } from 'react'
import { Box, Button, IconButton } from '@mui/material'
import BookmarkAddedIcon from '@mui/icons-material/BookmarkAdded'
import CloseIcon from '@mui/icons-material/Close'
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined'
import RedoIcon from '@mui/icons-material/Redo'
import UndoIcon from '@mui/icons-material/Undo'
import { FINGER_PX, TOUCH } from './layout'
import { useTexts } from './texts'

/** Long enough to read it and reach the button. */
const SHOWN_MS = 8000
/** On a phone it covers a good part of the map, so it goes sooner. */
const SHOWN_SMALL_MS = 5000

/** Something that has just happened to the whole drawing. `offer` is the button for the opposite. */
export interface ToastMessage { readonly text: string; readonly kind: 'undone' | 'redone' | 'saved' | 'info'; readonly offer?: 'undo' | 'redo' }

const ICON: Record<ToastMessage['kind'], ReactElement> = { undone: <UndoIcon />, redone: <RedoIcon />, saved: <BookmarkAddedIcon />, info: <InfoOutlinedIcon /> }

/**
 * A short message over the map: "Vráceno: posunutí TP 3 · Znovu". Goes away by itself, but not
 * while somebody points at it or has the focus in it. A screen reader gets the same text from
 * the status line of the screen, so here it is no live region.
 */
export function Toast({ message, isSmall = false, onOffer, onClose }: { message: ToastMessage; isSmall?: boolean; onOffer: (offer: 'undo' | 'redo') => void; onClose: () => void }) {
  const { t } = useTexts()
  const [isHeld, setHeld] = useState(false)
  const close = useRef(onClose)
  useEffect(() => { close.current = onClose })
  useEffect(() => {
    if (isHeld) return
    const timer = setTimeout(() => close.current(), isSmall ? SHOWN_SMALL_MS : SHOWN_MS)
    return () => clearTimeout(timer)
  }, [isHeld, message, isSmall])
  const { text, kind, offer } = message
  return (
    <Box
      data-testid="toast" onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}
      sx={{
        display: 'flex', alignItems: 'center', gap: 1, maxWidth: 460, pl: 1.25, pr: 0.5, py: 0.5, borderRadius: 1, bgcolor: '#263238', color: '#fff', boxShadow: 4, fontSize: 14, lineHeight: 1.3,
        '& > svg': { fontSize: 19, flexShrink: 0 },
        '& .MuiButton-root': { px: 1.25, color: '#fff', borderColor: '#90A4AE', whiteSpace: 'nowrap', flexShrink: 0, '&:hover': { borderColor: '#fff', bgcolor: 'rgba(255,255,255,0.1)' } },
        '& .Mui-focusVisible': { outline: '3px solid #90CAF9' },
      }}
    >
      {ICON[kind]}
      {/* The buttons go under the text where beside them one word would be left on a line. */}
      <Box sx={{ flex: 1, minWidth: 0, display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', columnGap: 1 }}>
        {/* A name of a variant can be one long word. */}
        <Box component="span" sx={{ flex: '1 1 128px', minWidth: 0, overflowWrap: 'anywhere' }}>{text}</Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          {offer && <Button size="small" variant="outlined" startIcon={offer === 'undo' ? <UndoIcon /> : <RedoIcon />} onClick={() => onOffer(offer)}>{t(`bar.${offer}`)}</Button>}
          <IconButton size="small" color="inherit" aria-label={t('toast.close')} title={t('toast.close')} onClick={onClose} sx={{ [TOUCH]: { width: FINGER_PX, height: FINGER_PX } }}><CloseIcon fontSize="small" /></IconButton>
        </Box>
      </Box>
    </Box>
  )
}
