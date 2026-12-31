import { useMemo } from 'react'
import { Button, CircularProgress } from '@mui/material'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import RefreshIcon from '@mui/icons-material/Refresh'
import { isWindowsApp } from '@airq/shared-platform'
import type { Notice } from '../../components/notices'
import { MapNotice } from '../MapNotice'
import { useTexts } from '../texts'
import { isOldAirspace, type AirspaceState } from './useAirspace'

const NEW_VERSION = 'https://github.com/lbehounek/AirQ-Competition-Helpers/releases/latest'
const AIP = 'https://aim.rlp.cz/'

/**
 * That the airspace is still being loaded, is missing or old; null when all is well. It is
 * for the map and for the picker, and it cannot be closed: without it a map without areas
 * looks like a sky without them. After an update of the app the file is no longer there and
 * asking again would not help; then it offers `onReload`, by default loading the page anew.
 *
 * The Windows app never updates itself, so there the warning leads to the new version. The
 * web is always the newest one, so there it leads to where the valid airspace is.
 */
export function useAirspaceNotice({ file, failure, retry }: AirspaceState, onReload: () => void = () => window.location.reload()): Notice | null {
  const { t, day } = useTexts()
  return useMemo(() => {
    if (failure) {
      const isGone = failure === 'missing', text = t('airspace.failed')
      return {
        id: 'airspace', severity: 'error', text,
        node: (
          <MapNotice severity="error" action={<Button size="small" color="inherit" startIcon={<RefreshIcon />} onClick={isGone ? onReload : retry}>{t(isGone ? 'data.reload' : 'data.retry')}</Button>}>
            {text}
          </MapNotice>
        ),
      }
    }
    if (!file) {
      const text = t('airspace.loading'), icon = <CircularProgress size={16} />
      return { id: 'airspace', severity: 'info', isWait: true, text, icon, node: <MapNotice severity="info" icon={icon}>{text}</MapNotice> }
    }
    if (!isOldAirspace(file.data)) return null
    const isWindows = isWindowsApp(), text = t('airspace.old', { day: day(file.data) })
    return {
      id: 'airspace', severity: 'warning', text,
      node: (
        <MapNotice severity="warning" action={(
          <Button size="small" color="inherit" startIcon={<OpenInNewIcon />} href={isWindows ? NEW_VERSION : AIP} target="_blank" rel="noopener noreferrer">
            {t(isWindows ? 'airspace.newest' : 'airspace.current')}
          </Button>
        )}>
          {text}
        </MapNotice>
      ),
    }
  }, [file, failure, retry, onReload, t, day])
}
