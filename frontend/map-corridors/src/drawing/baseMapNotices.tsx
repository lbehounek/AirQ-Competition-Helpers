import { Button, CircularProgress } from '@mui/material'
import RefreshIcon from '@mui/icons-material/Refresh'
import type { Notice } from '../components/notices'
import type { BaseMapWatch } from '../hooks/useMapStyle'
import { MapNotice } from './MapNotice'

/** What is wrong with the base map as notices, with the words of the screen it is on. */
export function baseMapNotices({ trouble, dismiss, retry, isRetrying }: BaseMapWatch, words: Record<'replaced' | 'blank' | 'retry' | 'retrying', string>): Notice[] {
  if (!trouble) return []
  const text = words[trouble]
  if (trouble === 'replaced') return [{ id: 'base', severity: 'info', text, node: <MapNotice severity="info" onClose={dismiss}>{text}</MapNotice> }]
  return [{
    id: 'base', severity: 'warning', text,
    node: (
      <MapNotice severity="warning" action={(
        <Button size="small" color="inherit" disabled={isRetrying} startIcon={isRetrying ? <CircularProgress size={16} color="inherit" /> : <RefreshIcon />} onClick={retry}>
          {words[isRetrying ? 'retrying' : 'retry']}
        </Button>
      )}>
        {text}
      </MapNotice>
    ),
  }]
}
