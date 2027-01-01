import { Box } from '@mui/material'
import type { Layer as Kind, LngLat } from '@airq/shared-route-network'
import { Marker } from '../mapEngine'
import { LOOK } from './look'

/**
 * Where a point would go: a ring around the place, with the icon of what lies there. Open in
 * the middle, because on a map of the whole course the place is a few pixels from the point.
 */
export function TargetMark({ at: [lng, lat], onto }: { at: LngLat; onto: Kind }) {
  const { icon, color } = LOOK[onto]
  return (
    <Marker longitude={lng} latitude={lat} style={{ zIndex: 3, pointerEvents: 'none' }}>
      <Box aria-hidden data-testid="target" data-onto={onto} sx={{ position: 'relative', width: 38, height: 38, borderRadius: '50%', border: `4px solid ${color}`, boxShadow: '0 0 0 2px #fff, inset 0 0 0 2px #fff' }}>
        <Box sx={{ position: 'absolute', left: 24, top: -18, display: 'grid', placeItems: 'center', width: 26, height: 26, borderRadius: '50%', bgcolor: color, color: '#fff', border: '2px solid #fff', '& svg': { fontSize: 16 } }}>{icon}</Box>
      </Box>
    </Marker>
  )
}
