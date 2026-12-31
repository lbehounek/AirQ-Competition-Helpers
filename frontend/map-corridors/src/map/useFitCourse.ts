import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, type RefObject } from 'react'
import type { MapRef } from 'react-map-gl/mapbox'
import type { GeoJSON } from 'geojson'
import { boundsOf, boundsOfEverything, boundsOfGeoJson, type Bounds, type Place } from './bounds'
import { roomOf, watchCovers, type Room } from './mapRoom'

/** Room around the course for the names of its points, which are centred on them. */
const EDGE = { x: 40, y: 28 }
/** One point alone, or photos of one place, are shown from this near. */
const NEAREST = 18
const MOVE_MS = 600

/** The padding with which the bounds end up in the free part of a map of this size. */
export function paddingFor(size: { width: number; height: number }, free: Room): Room {
  // On a very low map the usual edge would leave nothing.
  const x = Math.min(EDGE.x, (free.right - free.left) * 0.15), y = Math.min(EDGE.y, (free.bottom - free.top) * 0.15)
  return { left: free.left + x, top: free.top + y, right: size.width - free.right + x, bottom: size.height - free.bottom + y }
}

/**
 * Shows the whole course with the photos around it: when the map opens, when the course is
 * another one, after an import and on the button.
 *
 * WHY it stays with it until the user moves the map: the banner above the map, the photo list
 * and the photos without GPS come a moment after the map. A changed size stops a running
 * movement in both map libraries, so the map used to stay half way, and what came later over
 * the map covered the end of the course (2026-12-31).
 */
export function useFitCourse({ mapRef, isMapLoaded, course, draft, photos }: {
  mapRef: RefObject<MapRef | null>
  isMapLoaded: boolean
  /** The course; without one the unfinished drawing is shown. */
  course: GeoJSON | undefined
  draft: readonly (readonly [number, number])[] | undefined
  photos: readonly Place[]
}) {
  const target = useRef<Bounds | null>(null)
  /** Nobody has moved the map since it showed everything. */
  const isKept = useRef(true)
  const base = useMemo(() => boundsOfGeoJson(course) ?? boundsOf(draft ?? []), [course, draft])
  const latest = useRef({ base, photos })
  useLayoutEffect(() => { latest.current = { base, photos } })

  const fit = useCallback((duration: number) => {
    const map = mapRef.current?.getMap()
    if (!map || !target.current) return
    const container = map.getContainer()
    const size = { width: container.clientWidth, height: container.clientHeight }
    if (!size.width || !size.height) return
    map.fitBounds(target.current, { padding: paddingFor(size, roomOf(container)), maxZoom: NEAREST, duration })
  }, [mapRef])

  /** Show everything there is now, and `more` that is only on its way into the props. */
  const showEverything = useCallback((more: readonly Place[] = [], duration = MOVE_MS) => {
    target.current = boundsOfEverything(latest.current.base, [...latest.current.photos, ...more])
    isKept.current = true
    fit(duration)
  }, [fit])
  /** The user went elsewhere: from now on the map stays where it is. */
  const letGo = useCallback(() => { isKept.current = false }, [])

  useEffect(() => {
    // At once the first time: the way from the middle of Europe says nothing.
    if (isMapLoaded && base) showEverything([], target.current ? MOVE_MS : 0)
  }, [isMapLoaded, base, showEverything])

  const hasPhotos = photos.length > 0
  useEffect(() => {
    // Photos without a course; not one that the user has just put on the map himself.
    if (isMapLoaded && hasPhotos && !latest.current.base && isKept.current) showEverything([], 0)
  }, [isMapLoaded, hasPhotos, showEverything])

  useEffect(() => {
    const map = isMapLoaded ? mapRef.current?.getMap() : undefined
    if (!map) return
    let frame = 0
    const again = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => { if (isKept.current) fit(0) })
    }
    // Only movements by hand have an original event; ours and those of a changed size have none.
    const onMoveStart = (event: { originalEvent?: unknown }) => { if (event.originalEvent) letGo() }
    map.on('resize', again)
    map.on('movestart', onMoveStart as never)
    const stopWatching = watchCovers(map.getContainer(), again)
    return () => {
      cancelAnimationFrame(frame)
      map.off('resize', again)
      map.off('movestart', onMoveStart as never)
      stopWatching()
    }
  }, [mapRef, isMapLoaded, fit, letGo])

  return { showEverything, letGo, hasSomething: base !== null || hasPhotos, hasCourse: base !== null }
}
