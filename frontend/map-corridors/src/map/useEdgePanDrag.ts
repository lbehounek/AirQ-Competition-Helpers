import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { MapRef } from 'react-map-gl/mapbox'

/**
 * Edge-pan marker drag.
 *
 * react-map-gl's built-in `draggable` Marker is pointer-event driven: the
 * marker's lng/lat is recomputed only on `pointermove`. That makes it
 * impossible to auto-scroll the map while the user holds the cursor still near
 * a viewport edge — mapbox would re-project the dot at its last *geographic*
 * position and it would slide away from the cursor as the map moves.
 *
 * This hook replaces the native drag with a custom pointer drag that owns the
 * animation loop: while the cursor is within `EDGE_ZONE_PX` of an edge, the map
 * pans every frame and the marker's lng/lat is re-derived from the (stationary)
 * cursor each frame, so the dot stays glued to the cursor while new map area
 * scrolls into view. Lets the user drag a marker anywhere — including off the
 * current screen — in one continuous motion.
 *
 * Used by all four draggable marker types in `MapProviderView` (KML/click,
 * photo, ground, provisional) via the {@link MarkerDragHandle} wrapper.
 */

// How close (px) the cursor must get to an edge before auto-pan kicks in.
export const EDGE_ZONE_PX = 64
// Max pan speed at (or past) the very edge, in px per animation frame (~60fps).
export const MAX_PAN_PX_PER_FRAME = 18
// Below this many px of cursor travel a gesture is treated as a click, not a
// drag — mirrors the 8px threshold the native handlers used.
const DEFAULT_CLICK_THRESHOLD_PX = 8

/** Modifier-key state at the moment a tap is recognised. Lets a click handler
 *  branch (e.g. Ctrl/Cmd/Shift-click → multi-select vs plain click → open). */
export type ClickMods = { ctrl: boolean; meta: boolean; shift: boolean }

const readMods = (e: PointerEvent): ClickMods => ({
  ctrl: e.ctrlKey,
  meta: e.metaKey,
  shift: e.shiftKey,
})

export type DragHandleConfig = {
  id: string
  /** Marker's true anchor at drag start (not a fan-offset/override position). */
  lng: number
  lat: number
  /** Commit a real move (cursor travelled past the click threshold, or the map
   *  auto-panned during the gesture). */
  onCommit: (lng: number, lat: number) => void
  /** A tap that never crossed the threshold — open a popup, select, etc. The
   *  modifier-key state at pointer-up is forwarded so callers can distinguish a
   *  plain click from a Ctrl/Cmd/Shift-click. */
  onClick?: (mods: ClickMods) => void
  clickThresholdPx?: number
}

export type EdgePanDragController = {
  startDrag: (e: PointerEvent, cfg: DragHandleConfig) => void
}

type DragState = {
  // Captured once at grab time and never reassigned — `readonly` so a future
  // edit can't corrupt the click-threshold baseline or grab offset mid-gesture.
  readonly cfg: DragHandleConfig
  readonly pointerId: number
  /** Cursor-to-anchor pixel offset captured at grab time (keeps the grab point
   *  under the cursor as it moves). */
  readonly offsetX: number
  readonly offsetY: number
  readonly startCx: number
  readonly startCy: number
  // Mutated as the gesture progresses.
  lastCx: number
  lastCy: number
  vx: number
  vy: number
  raf: number | null
  /** A real move happened (threshold crossed or an auto-pan occurred). */
  moved: boolean
  curLng: number
  curLat: number
  /** Modifier keys, captured at grab time and refreshed at pointer-up so a
   *  tap forwards the modifier state at the click, not at the press. */
  mods: ClickMods
}

// Eased 0→1 ramp inside the edge zone; clamps so a cursor *past* the edge
// (negative px or beyond width/height) pins at full speed. Negative result =
// pan toward the low edge (left/top), positive = high edge (right/bottom), 0 =
// outside both zones. Exported for unit tests.
export function edgeVelocity(px: number, size: number): number {
  const ease = (d: number) => {
    const x = Math.min(Math.max(d, 0), 1)
    return x * x
  }
  if (px < EDGE_ZONE_PX) return -ease((EDGE_ZONE_PX - px) / EDGE_ZONE_PX) * MAX_PAN_PX_PER_FRAME
  if (px > size - EDGE_ZONE_PX) return ease((px - (size - EDGE_ZONE_PX)) / EDGE_ZONE_PX) * MAX_PAN_PX_PER_FRAME
  return 0
}

type ActiveDrag = { id: string; lng: number; lat: number } | null

/**
 * Swallow the click a browser makes when the button of a finished drag is let go. The marker
 * is no longer under the cursor after a cancelled drag (nor always after a quick one), so that
 * click went to the map, and in course drawing it added a point nobody wanted (2026-12-31).
 *
 * It waits until the next press, not for some time: after Escape the button can be held for as
 * long as the user likes. A "click" made by a key has no `detail` and belongs to its button.
 */
function swallowNextClick(): void {
  const stop = () => {
    window.removeEventListener('click', onClick, true)
    window.removeEventListener('pointerdown', stop, true)
  }
  const onClick = (e: MouseEvent) => {
    if (!e.detail) return
    e.stopPropagation()
    e.preventDefault()
    stop()
  }
  window.addEventListener('click', onClick, true)
  window.addEventListener('pointerdown', stop, true)
}

// Builds the stable drag controller once. Every handler closes over the same
// `state` + `mapRef`, so add/removeEventListener stays symmetric. The mutable
// drag state is a plain closure variable (not a React ref) so it's never read
// during render. Exported so the drag state machine can be unit-tested with a
// fake map + fake requestAnimationFrame (see useEdgePanDrag.test.ts).
export function createEdgePanController(
  mapRef: React.RefObject<MapRef | null>,
  setActiveDrag: (d: ActiveDrag) => void,
): EdgePanDragController & { destroy: () => void } {
    let state: DragState | null = null
    const getMap = () => mapRef.current?.getMap() ?? null
    type MapboxMap = NonNullable<ReturnType<typeof getMap>>

    // Re-derive the marker's lng/lat from the current cursor position and the
    // grab offset, then publish it so the marker re-renders under the cursor.
    const syncMarker = (map: MapboxMap, st: DragState) => {
      const rect = map.getCanvas().getBoundingClientRect()
      const px = st.lastCx - rect.left - st.offsetX
      const py = st.lastCy - rect.top - st.offsetY
      const ll = map.unproject([px, py])
      st.curLng = ll.lng
      st.curLat = ll.lat
      setActiveDrag({ id: st.cfg.id, lng: ll.lng, lat: ll.lat })
    }

    const updateVelocity = (map: MapboxMap, st: DragState) => {
      const rect = map.getCanvas().getBoundingClientRect()
      st.vx = edgeVelocity(st.lastCx - rect.left, rect.width)
      st.vy = edgeVelocity(st.lastCy - rect.top, rect.height)
    }

    const tick = () => {
      const st = state
      if (!st) return
      st.raf = null
      const map = getMap()
      if (!map) return
      if (!st.vx && !st.vy) return // idle out; a later pointermove restarts it
      map.panBy([st.vx, st.vy], { duration: 0 })
      st.moved = true // an auto-pan is, by definition, a real move
      syncMarker(map, st) // keep the dot under the (stationary) cursor
      st.raf = requestAnimationFrame(tick)
    }

    const ensureRaf = (st: DragState) => {
      if (st.raf == null && (st.vx || st.vy)) st.raf = requestAnimationFrame(tick)
    }

    const onPointerMove = (e: PointerEvent) => {
      const st = state
      if (!st || e.pointerId !== st.pointerId) return
      const map = getMap()
      if (!map) return
      st.lastCx = e.clientX
      st.lastCy = e.clientY
      // Below the click threshold the gesture is still a potential tap: track
      // the cursor but DON'T move the dot or start auto-pan yet, so a click
      // never visually nudges the marker (parity with the native draggable,
      // which only repositioned once the drag was recognised).
      if (!st.moved) {
        const threshold = st.cfg.clickThresholdPx ?? DEFAULT_CLICK_THRESHOLD_PX
        const ddx = e.clientX - st.startCx
        const ddy = e.clientY - st.startCy
        if (ddx * ddx + ddy * ddy < threshold * threshold) return
        st.moved = true
      }
      syncMarker(map, st) // keep the grab point under the cursor
      updateVelocity(map, st)
      ensureRaf(st)
    }

    const removeWindowListeners = () => {
      window.removeEventListener('pointermove', onPointerMove)
      window.removeEventListener('pointerup', onPointerUp)
      window.removeEventListener('pointercancel', onPointerCancel)
      window.removeEventListener('blur', onBlur)
      window.removeEventListener('keydown', onKeyDown, true)
    }

    const endDrag = (commit: boolean) => {
      const st = state
      removeWindowListeners()
      if (!st) {
        setActiveDrag(null)
        return
      }
      if (st.raf != null) cancelAnimationFrame(st.raf)
      state = null
      // Only a tap may end as a click.
      if (!commit || st.moved) swallowNextClick()
      if (commit) {
        if (st.moved) st.cfg.onCommit(st.curLng, st.curLat)
        else st.cfg.onClick?.(st.mods)
      }
      // On cancel (Escape / blur / pointercancel) we simply drop the override;
      // the marker snaps back to its prop-driven (original) position.
      setActiveDrag(null)
    }

    function onPointerUp(e: PointerEvent) {
      const st = state
      if (st && e.pointerId !== st.pointerId) return
      // Refresh modifiers from the up-event so "Ctrl/Cmd/Shift-click" reflects
      // the key state at the click, not whatever was held at press time.
      if (st) st.mods = readMods(e)
      endDrag(true)
    }
    function onPointerCancel() {
      endDrag(false)
    }
    function onBlur() {
      endDrag(false)
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== 'Escape') return
      // This Escape is used up: whoever else listens must not clear a selection by it, too.
      e.preventDefault()
      endDrag(false)
    }

    const startDrag = (e: PointerEvent, cfg: DragHandleConfig) => {
      const map = getMap()
      if (!map) return
      // Defensively end any prior drag (no stray RAF/listeners).
      if (state) endDrag(false)
      const rect = map.getCanvas().getBoundingClientRect()
      const anchor = map.project([cfg.lng, cfg.lat])
      const cursorX = e.clientX - rect.left
      const cursorY = e.clientY - rect.top
      state = {
        cfg,
        pointerId: e.pointerId,
        offsetX: cursorX - anchor.x,
        offsetY: cursorY - anchor.y,
        startCx: e.clientX,
        startCy: e.clientY,
        lastCx: e.clientX,
        lastCy: e.clientY,
        vx: 0,
        vy: 0,
        raf: null,
        moved: false,
        curLng: cfg.lng,
        curLat: cfg.lat,
        mods: readMods(e),
      }
      setActiveDrag({ id: cfg.id, lng: cfg.lng, lat: cfg.lat })
      window.addEventListener('pointermove', onPointerMove)
      window.addEventListener('pointerup', onPointerUp)
      window.addEventListener('pointercancel', onPointerCancel)
      window.addEventListener('blur', onBlur)
      // Before all the others, so that they see that it was used.
      window.addEventListener('keydown', onKeyDown, true)
    }

    return { startDrag, destroy: () => endDrag(false) }
}

export function useEdgePanDrag(mapRef: React.RefObject<MapRef | null>): {
  activeDrag: ActiveDrag
  controller: EdgePanDragController
} {
  const [activeDrag, setActiveDrag] = useState<ActiveDrag>(null)
  // The controller is built lazily on first use *inside* a callback (never
  // during render), so the ref is only ever touched outside render — keeping
  // the react-hooks/refs rule happy while staying a stable singleton.
  const ctrlRef = useRef<(EdgePanDragController & { destroy: () => void }) | null>(null)
  const getController = useCallback(() => {
    if (!ctrlRef.current) ctrlRef.current = createEdgePanController(mapRef, setActiveDrag)
    return ctrlRef.current
  }, [mapRef, setActiveDrag])

  // Tear down a drag in flight if the map unmounts mid-gesture.
  useEffect(() => () => { ctrlRef.current?.destroy() }, [])

  const controller = useMemo<EdgePanDragController>(
    () => ({ startDrag: (e, cfg) => getController().startDrag(e, cfg) }),
    [getController],
  )
  return { activeDrag, controller }
}
