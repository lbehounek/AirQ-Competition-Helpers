import { useEffect, useId, useReducer } from 'react'
import { Box, IconButton, Paper, Stack, Typography } from '@mui/material'
import CloseIcon from '@mui/icons-material/Close'
import FlightIcon from '@mui/icons-material/Flight'
import type { Airspace, LngLat } from '@airq/shared-route-network'
import { FINGER_BUTTONS } from '../layout'
import { useTexts } from '../texts'
import { GROUPS, groupOf, limitsOf, textOf } from './groups'
import { readableName } from './inactive'

/** What the card needs of the map; both libraries have it. */
interface CardMap {
  project: (at: [number, number]) => { x: number; y: number }
  getContainer: () => HTMLElement
  on: (event: 'move', listener: () => void) => unknown
  off: (event: 'move', listener: () => void) => unknown
}

const WIDTH = 270
/** Free room around the card, and between it and the place it is about. */
const GAP = 10

/**
 * A small card with all the areas at a clicked place and their heights: on the map they lie
 * over one another, and which name belongs to which outline cannot be told. It keeps to its
 * place when the map moves, on the side where the map has more room, and scrolls inside
 * rather than reach over an edge. Goes inside a `<MapGL>`.
 */
export function AirspaceCard({ map, at, areas, onClose }: { map: CardMap; at: LngLat; areas: readonly Airspace[]; onClose: () => void }) {
  const texts = useTexts(), { t } = texts
  const title = useId()
  // Where the place is on the screen is known by the map only, so the card is drawn again when that moves.
  const [, redraw] = useReducer((count: number) => count + 1, 0)
  useEffect(() => {
    map.on('move', redraw)
    return () => { map.off('move', redraw) }
  }, [map])
  const { x, y } = map.project([at[0], at[1]]), { clientWidth: width, clientHeight: height } = map.getContainer()
  if (width && (x < 0 || y < 0 || x > width || y > height)) return null
  const isBelow = y < height / 2
  return (
    <>
      <Box aria-hidden sx={{ position: 'absolute', left: x, top: y, width: 12, height: 12, m: '-6px', borderRadius: '50%', bgcolor: '#1A202C', border: '2px solid #fff', boxShadow: 2, zIndex: 5, pointerEvents: 'none' }} />
      <Paper
        role="region" aria-labelledby={title} elevation={6} data-testid="airspace-card"
        sx={{
          position: 'absolute', zIndex: 5, width: WIDTH, maxWidth: `calc(100% - ${2 * GAP}px)`, p: 1.25, overflowY: 'auto', cursor: 'default', ...FINGER_BUTTONS,
          left: `clamp(${GAP}px, ${Math.round(x - WIDTH / 2)}px, max(${GAP}px, calc(100% - ${WIDTH + GAP}px)))`,
          maxHeight: Math.max(isBelow ? height - y : y, 0) - 2 * GAP || undefined,
          ...(isBelow ? { top: y + GAP } : { bottom: height - y + GAP }),
        }}
      >
        <Stack direction="row" spacing={0.75} sx={{ alignItems: 'center', color: 'text.primary' }}>
          <FlightIcon fontSize="small" />
          <Typography id={title} component="h2" variant="body2" sx={{ flex: 1, fontWeight: 700, color: 'inherit' }}>{t('airspace.here')}</Typography>
          <IconButton size="small" aria-label={t('bar.close')} title={t('bar.close')} onClick={onClose}><CloseIcon fontSize="small" /></IconButton>
        </Stack>
        <Box component="ul" sx={{ listStyle: 'none', m: 0, p: 0 }}>
          {areas.map((area) => {
            const { icon, color } = GROUPS[groupOf(area)]
            return (
              <Stack component="li" key={textOf(area)} direction="row" spacing={0.75} sx={{ color, alignItems: 'flex-start', mt: 0.75, '& svg': { fontSize: 19, flexShrink: 0 } }}>
                {icon}
                <Typography component="span" variant="body2" sx={{ color: 'inherit', lineHeight: 1.3, minWidth: 0, overflowWrap: 'anywhere' }}><b>{readableName(area.name, texts)}</b><br />{limitsOf(area)}</Typography>
              </Stack>
            )
          })}
        </Box>
      </Paper>
    </>
  )
}
