// The only way from the app into course drawing. The drawing itself, with the search and its
// texts, is loaded when it is first opened, so nothing else here may import from this folder
// (the airspace for the photo map is in ./airspace, and ./drawingStore, which imports nothing,
// keeps the steps while the drawing is closed).
import { Component, lazy, Suspense, useState, type ReactNode } from 'react'
import { Button, CircularProgress, Stack, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import RefreshIcon from '@mui/icons-material/Refresh'
import SystemUpdateAltIcon from '@mui/icons-material/SystemUpdateAlt'
import { useI18n } from '../contexts/I18nContext'
import { OPENING_TEXTS } from './openingTexts'
import type { DrawingModeProps } from './types'

export type { PlacedPhoto } from './courseFeatures'
export type { DrawingModeProps } from './types'

const DrawingScreen = lazy(() => import('./DrawingScreen'))

/** Course drawing. Fills its parent, which has to have a size. */
export function DrawingMode(props: DrawingModeProps) {
  const texts = OPENING_TEXTS[useI18n().locale]
  const { onClose, reload = () => window.location.reload() } = props
  const [reloading, setReloading] = useState<'no' | 'waiting' | 'failed'>('no')
  /** The drawing is stored with every change, but photos may still be on their way in; `reload` waits for them. */
  const onReload = async () => {
    setReloading('waiting')
    try {
      if (await reload() !== false) return
    } catch (error) {
      console.error('[drawing] the page was not loaded anew:', error)
    }
    setReloading('failed')
  }
  return (
    <FailureBoundary fallback={(
      <Centred role="alert">
        <SystemUpdateAltIcon color="primary" sx={{ fontSize: 40 }} />
        <Typography sx={{ fontWeight: 600, color: 'text.primary' }}>{texts.failed}</Typography>
        <Typography variant="body2">{texts.why}</Typography>
        {reloading === 'failed' && <Typography variant="body2" color="error">{texts.notSaved}</Typography>}
        <Stack direction="row" useFlexGap spacing={1} sx={{ flexWrap: 'wrap', justifyContent: 'center' }}>
          <Button
            variant="contained" disabled={reloading === 'waiting'} onClick={() => void onReload()}
            startIcon={reloading === 'waiting' ? <CircularProgress size={18} color="inherit" /> : <RefreshIcon />}
          >
            {reloading === 'waiting' ? texts.reloading : texts.reload}
          </Button>
          <Button variant="outlined" disabled={reloading === 'waiting'} startIcon={<CloseIcon />} onClick={onClose}>{texts.close}</Button>
        </Stack>
      </Centred>
    )}>
      <Suspense fallback={<Centred role="status"><CircularProgress /><Typography>{texts.opening}</Typography></Centred>}>
        <DrawingScreen {...props} />
      </Suspense>
    </FailureBoundary>
  )
}

const Centred = ({ role, children }: { role: 'alert' | 'status'; children: ReactNode }) => (
  <Stack role={role} spacing={1.5} sx={{ height: '100%', alignItems: 'center', justifyContent: 'center', textAlign: 'center', p: 2, bgcolor: '#fff' }}>{children}</Stack>
)

/**
 * Shows `fallback` when the drawing could not be loaded, mostly because a new version of the
 * app was published since the page was opened, or when it broke down.
 */
class FailureBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { hasFailed: boolean }> {
  state = { hasFailed: false }
  static getDerivedStateFromError = () => ({ hasFailed: true })
  componentDidCatch(error: unknown) { console.error('[drawing] could not be shown:', error) }
  render() { return this.state.hasFailed ? this.props.fallback : this.props.children }
}
