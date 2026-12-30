import { Button } from '@mui/material'
import OpenInNewIcon from '@mui/icons-material/OpenInNew'
import RefreshIcon from '@mui/icons-material/Refresh'
import { isWindowsApp } from '@airq/shared-platform'
import { MapNotice } from '../MapNotice'
import { useTexts } from '../texts'
import { isOldAirspace, type AirspaceState } from './useAirspace'

const NEW_VERSION = 'https://github.com/lbehounek/AirQ-Competition-Helpers/releases/latest'
const AIP = 'https://aim.rlp.cz/'

/**
 * The lasting warning that the airspace is missing or old; nothing when all is well. It is
 * for the map and for the picker, and it cannot be closed: without it a map without areas
 * looks like a sky without them. After an update of the app the file is no longer there and
 * asking again would not help; then it offers `onReload`, by default loading the page anew.
 *
 * The Windows app never updates itself, so there the warning leads to the new version. The
 * web is always the newest one, so there it leads to where the valid airspace is.
 */
export function AirspaceWarning({ airspace: { file, failure, retry }, onReload = () => window.location.reload() }: { airspace: AirspaceState; onReload?: () => void }) {
  const { t, day } = useTexts()
  if (failure) {
    const isGone = failure === 'missing'
    return (
      <MapNotice severity="error" action={<Button size="small" color="inherit" startIcon={<RefreshIcon />} onClick={isGone ? onReload : retry}>{t(isGone ? 'data.reload' : 'data.retry')}</Button>}>
        {t('airspace.failed')}
      </MapNotice>
    )
  }
  if (!file || !isOldAirspace(file.data)) return null
  const isWindows = isWindowsApp()
  return (
    <MapNotice severity="warning" action={(
      <Button size="small" color="inherit" startIcon={<OpenInNewIcon />} href={isWindows ? NEW_VERSION : AIP} target="_blank" rel="noopener noreferrer">
        {t(isWindows ? 'airspace.newest' : 'airspace.current')}
      </Button>
    )}>
      {t('airspace.old', { day: day(file.data) })}
    </MapNotice>
  )
}
