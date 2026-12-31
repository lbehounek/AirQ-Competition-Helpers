import { useCallback, useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react'
import { Box, Button, Drawer, IconButton, Typography } from '@mui/material'
import { ArrowBack, Close } from '@mui/icons-material'
import type { MapRef } from 'react-map-gl/mapbox'
import { Popup } from '../../mapEngine'
import { TOUCH, TOUCH_PX, useSmallScreen } from '../../components/deviceShape'
import { useI18n } from '../../contexts/I18nContext'
import { roomOf } from '../mapRoom'
import { PIN_GAP, placePopup } from './placePopup'

export interface MapItemWindowProps {
  mapRef: RefObject<MapRef | null>
  lng: number
  lat: number
  /** How far from its place the pin is drawn, see useMarkerFan. */
  offset?: readonly [number, number]
  title: string
  onClose: () => void
  /** The way back to the photo list which this was opened from. */
  onBackToList?: () => void
  children: ReactNode
}

const NOT_MOVED = [0, 0] as const
/** The tip of the window and the padding around its content, as both map libraries draw them. */
const POPUP_FRAME_PX = 36
/** The pin is not left closer than this to the sheet or to the top. */
const PIN_ROOM_PX = 28

/**
 * The window of something on the map. On a computer it stays beside its pin, on a phone it is
 * a sheet over everything: there it used to be longer than the map and lay under the photo
 * list, the photos without GPS and the credits (2026-12-31).
 */
export function MapItemWindow(props: MapItemWindowProps) {
  return useSmallScreen() ? <ItemSheet {...props} /> : <ItemPopup {...props} />
}

/** Runs `place` now, or when the map that is on its way has arrived. Returns the way to call it off. */
function onceStill(mapRef: RefObject<MapRef | null>, place: (map: ReturnType<MapRef['getMap']>) => void): () => void {
  const map = mapRef.current?.getMap()
  if (!map) return () => {}
  const run = () => place(map)
  // A moment later: the window has its size only when it is in the page.
  const frame = requestAnimationFrame(() => {
    if (map.isMoving()) map.once('moveend', run)
    else run()
  })
  return () => { cancelAnimationFrame(frame); map.off('moveend', run) }
}

function ItemPopup({ mapRef, lng, lat, offset = NOT_MOVED, title, onClose, children }: MapItemWindowProps) {
  const box = useRef<HTMLDivElement>(null)
  const [place, setPlace] = useState<{ anchor: 'top' | 'bottom'; maxHeight: number | undefined }>({ anchor: 'top', maxHeight: undefined })
  const [offsetX, offsetY] = offset
  useEffect(() => onceStill(mapRef, (map) => {
    const popup = box.current?.closest<HTMLElement>('.maplibregl-popup, .mapboxgl-popup')
    if (!popup || !box.current) return
    // Small things in the corners may be covered for a while. Beside them there is often too little room.
    const room = roomOf(map.getContainer(), ['right'])
    const maxHeight = Math.max(120, room.bottom - room.top - POPUP_FRAME_PX - PIN_GAP)
    const { x, y } = map.project([lng, lat])
    const size = { width: popup.offsetWidth, height: Math.min(popup.offsetHeight, maxHeight + POPUP_FRAME_PX) }
    const { anchor, shift } = placePopup({ x: x + offsetX, y: y + offsetY }, size, room)
    setPlace({ anchor, maxHeight })
    if (shift.x || shift.y) map.panBy([-shift.x, -shift.y], { duration: 250 })
  }), [mapRef, lng, lat, offsetX, offsetY])
  return (
    <Popup
      longitude={lng} latitude={lat} anchor={place.anchor} offset={[offsetX, offsetY + (place.anchor === 'top' ? PIN_GAP : -PIN_GAP)]}
      // One place decides what is open (openWindow/useOpenWindow.ts). Closed by the library too, a
      // click on another pin closed the window it had just opened.
      closeButton={false} closeOnClick={false} closeOnMove={false} maxWidth="none" style={POPUP_STYLE}
    >
      <Box ref={box} role="dialog" aria-label={title} data-testid="item-window" sx={{ maxHeight: place.maxHeight, overflowY: 'auto', fontFamily: 'inherit' }}>
        <Heading title={title} onClose={onClose} />
        {children}
      </Box>
    </Popup>
  )
}

/** Over the photo list, whose rows it would otherwise go under. */
const POPUP_STYLE = { zIndex: 26 }

function ItemSheet({ mapRef, lng, lat, title, onClose, onBackToList, children }: MapItemWindowProps) {
  const { t } = useI18n()
  const heading = useId()
  const [sheet, setSheet] = useState<HTMLElement | null>(null)
  /** Moves the map so that the pin is seen above the sheet. */
  const showPin = useCallback((map: ReturnType<MapRef['getMap']>) => {
    if (!sheet) return
    const container = map.getContainer(), box = container.getBoundingClientRect()
    // Not its rectangle: it is still sliding in.
    const free = Math.min(box.bottom, window.innerHeight - sheet.offsetHeight) - box.top
    if (free < 2 * PIN_ROOM_PX) return
    const pin = map.project([lng, lat])
    const isSeen = pin.y >= PIN_ROOM_PX && pin.y <= free - PIN_ROOM_PX && pin.x >= PIN_ROOM_PX && pin.x <= box.width - PIN_ROOM_PX
    if (!isSeen) map.panBy([pin.x - box.width / 2, pin.y - free / 2], { duration: 250 })
  }, [sheet, lng, lat])
  useEffect(() => onceStill(mapRef, showPin), [mapRef, showPin])
  return (
    <Drawer
      anchor="bottom" open onClose={onClose}
      slotProps={{
        paper: {
          ref: setSheet, role: 'dialog', 'aria-labelledby': heading, 'data-testid': 'item-window',
          sx: { maxHeight: '88dvh', borderRadius: '16px 16px 0 0', px: 2, pt: 0.5, pb: 'max(16px, env(safe-area-inset-bottom))' },
        } as object,
        // Light: the pin above the sheet has to be seen.
        backdrop: { sx: { bgcolor: 'rgba(0,0,0,0.18)' } },
      }}
    >
      {onBackToList && (
        <Box sx={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <Button startIcon={<ArrowBack />} onClick={onBackToList} sx={{ ml: -1, px: 1, minHeight: TOUCH_PX }}>{t('photo.list.back')}</Button>
          <CloseButton onClose={onClose} />
        </Box>
      )}
      <Heading id={heading} title={title} onClose={onBackToList ? undefined : onClose} />
      {children}
    </Drawer>
  )
}

/** The name of the thing and the cross, which stay in place while the rest scrolls. */
function Heading({ id, title, onClose }: { id?: string; title: string; onClose?: () => void }) {
  return (
    <Box sx={{ position: 'sticky', top: 0, zIndex: 1, bgcolor: '#fff', display: 'flex', alignItems: 'center', gap: 0.5, pb: 0.75, minHeight: 32 }}>
      <Typography id={id} component="h2" sx={{ flex: 1, minWidth: 0, maxWidth: { sm: 220 }, fontSize: 14, fontWeight: 600, lineHeight: 1.3, overflowWrap: 'anywhere', color: 'text.primary' }}>{title}</Typography>
      {onClose && <CloseButton onClose={onClose} />}
    </Box>
  )
}

function CloseButton({ onClose }: { onClose: () => void }) {
  const { t } = useI18n()
  return (
    <IconButton size="small" aria-label={t('photo.preview.close')} onClick={onClose} sx={{ ml: 'auto', mr: -0.5, color: 'text.primary', [TOUCH]: { width: TOUCH_PX, height: TOUCH_PX } }}>
      <Close fontSize="small" />
    </IconButton>
  )
}
