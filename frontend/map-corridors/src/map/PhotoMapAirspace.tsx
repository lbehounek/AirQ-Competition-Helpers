import { Component, lazy, Suspense, useState, type ReactElement, type ReactNode } from 'react'
import { Box, Button, CircularProgress } from '@mui/material'
import { Flight, Refresh } from '@mui/icons-material'
import { useI18n } from '../contexts/I18nContext'
import type { AirspaceOnMapProps } from './AirspaceOnMap'

// The areas, their patterns and their texts come with the first use; most competitions
// have their course checked before anybody places a photo.
const AirspaceOnMap = lazy(() => import('./AirspaceOnMap'))

/** The button in the corner of the photo map. On a phone it is only its icon. */
export function AirspaceMapButton({ icon, label, isOn = false, ...props }: {
  icon: ReactElement; label: string; isOn?: boolean; disabled?: boolean; onClick?: (event: { currentTarget: HTMLElement }) => void
  'aria-haspopup'?: 'dialog'; 'aria-expanded'?: boolean
}) {
  return (
    <Button
      size="small" variant={isOn ? 'contained' : 'outlined'} aria-label={label} title={label} {...props}
      sx={{
        minWidth: 40, minHeight: 36, px: { xs: 1, sm: 1.5 }, fontSize: 13, boxShadow: 2,
        ...(!isOn && { bgcolor: '#fff', color: 'text.primary', borderColor: 'grey.300', '&:hover': { bgcolor: 'grey.100' }, '&.Mui-disabled': { bgcolor: '#fff' } }),
        '& svg': { fontSize: 20 },
      }}
    >
      {icon}
      <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' }, ml: 1 }}>{label}</Box>
    </Button>
  )
}

/**
 * Airspace on the photo map: off until somebody asks for it. Goes inside the map. It is only
 * on the screen, never on the print, which is made by a map of its own (utils/mapCapture.ts).
 */
export function PhotoMapAirspace(props: Omit<AirspaceOnMapProps, 'map'> & { map: AirspaceOnMapProps['map'] | null }) {
  const { t } = useI18n()
  const [isWanted, setWanted] = useState(false)
  const label = t('photo.map.airspace')
  const { map, onReload } = props
  return (
    <Box sx={{ position: 'absolute', top: 12, left: 12, zIndex: 3 }}>
      {!isWanted || !map ? (
        <AirspaceMapButton icon={<Flight />} label={label} disabled={!map} onClick={() => setWanted(true)} />
      ) : (
        <FailureBoundary fallback={(
          // A tab from before a deploy: the part no longer exists under its old name.
          <Button size="small" variant="contained" color="error" startIcon={<Refresh />} onClick={onReload} sx={{ maxWidth: 260 }}>
            {t('photo.map.airspaceFailed')}
          </Button>
        )}>
          <Suspense fallback={<AirspaceMapButton icon={<CircularProgress size={18} color="inherit" />} label={label} disabled />}>
            <AirspaceOnMap {...props} map={map} />
          </Suspense>
        </FailureBoundary>
      )}
    </Box>
  )
}

/** Shows `fallback` when the part could not be loaded; the photo map around it goes on. */
class FailureBoundary extends Component<{ fallback: ReactNode; children: ReactNode }, { hasFailed: boolean }> {
  state = { hasFailed: false }
  static getDerivedStateFromError = () => ({ hasFailed: true })
  componentDidCatch(error: unknown) { console.error('[airspace] could not be shown:', error) }
  render() { return this.state.hasFailed ? this.props.fallback : this.props.children }
}
