import { useEffect, useState } from 'react'
import { Alert, Button, CircularProgress } from '@mui/material'
import { Refresh } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import { readMapToken } from '../config/mapToken'
import { getMapboxAccessToken } from '../config/mapProviders'

interface Props {
  /** Stores everything and loads the page again; resolves only when the page stays. */
  onReload: () => Promise<boolean>
  /** True while something runs that a reload would cut off, such as a photo import. */
  busy: boolean
}

/**
 * Says that the Mapbox token was changed in the Settings menu and offers to load the
 * page again. Renders nothing until that happens (desktop app only).
 *
 * Another token can mean another map library, and that is chosen before the first
 * render. The page does not reload by itself, because the user may be in the middle
 * of something; until then the map on screen keeps working with the old token.
 */
export function MapTokenNotice({ onReload, busy }: Props) {
  const { t } = useI18n()
  const [changed, setChanged] = useState(false)
  const [reloading, setReloading] = useState(false)

  useEffect(() => {
    let cancelled = false
    const stop = window.electronAPI?.onMapboxTokenSaved?.(() => {
      void readMapToken('mapbox').then((token) => {
        // Compared with the token in use: putting the old one back ends the message.
        if (!cancelled) setChanged(token !== (getMapboxAccessToken() ?? null))
      })
    })
    return () => { cancelled = true; stop?.() }
  }, [])

  /** When the page stays, the button can be pressed again. A save error is shown next to this. */
  const reload = async () => {
    setReloading(true)
    await onReload()
    setReloading(false)
  }

  if (!changed) return null
  return (
    <Alert
      severity="info"
      // The same layout as the "not saved" message: on a phone the button goes below.
      sx={{
        borderRadius: 0,
        flexWrap: { xs: 'wrap', sm: 'nowrap' },
        '& .MuiAlert-message': { flex: '1 1 0' },
        '& .MuiAlert-action': { flexBasis: { xs: '100%', sm: 'auto' }, justifyContent: 'flex-end' },
      }}
      data-testid="map-token-notice"
      action={
        <Button
          color="inherit"
          size="small"
          onClick={() => { void reload() }}
          disabled={busy || reloading}
          startIcon={reloading ? <CircularProgress size={14} color="inherit" /> : <Refresh />}
          sx={{ whiteSpace: 'nowrap' }}
        >
          {t(reloading ? 'mapToken.reloading' : 'mapToken.reload')}
        </Button>
      }
    >
      {t('mapToken.changed')}
    </Alert>
  )
}
