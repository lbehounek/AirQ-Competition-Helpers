import type { LngLat } from '@airq/shared-route-network'
import { centredAt, groundM, marginM } from './geometry'
import { chartAt } from './projection'
import { ORIENTATIONS, type MapSheet, type Orientation } from './types'

/** How a course goes onto a sheet: clear of the band along the edge, only into that band, or not at all. */
export type Fit = 'clear' | 'inMargin' | 'no'

/**
 * The sheet `like` put around `places`, turned the way they fit better: the way that leaves
 * more room at the tighter pair of sides. With the same room both ways it keeps `like`'s.
 * `fit` says how well it went; a course too big for the paper is still centred, so that the
 * user sees what sticks out. Needs one place at least.
 */
export function fitAround(places: readonly LngLat[], like: MapSheet): { sheet: MapSheet; fit: Fit } {
  // Laid out about the meridian through the middle of the places, which is within metres of the one the sheet will have.
  const lngs = places.map(([lng]) => lng), chart = chartAt((Math.min(...lngs) + Math.max(...lngs)) / 2)
  const spots = places.map(chart.forward), xs = spots.map(([x]) => x), ys = spots.map(([, y]) => y)
  const west = Math.min(...xs), east = Math.max(...xs), south = Math.min(...ys), north = Math.max(...ys)
  /** The least room left between the course and the edge of the map, in metres; negative when it sticks out. */
  const room = (orientation: Orientation) => {
    const { width, height } = groundM({ ...like, orientation })
    return Math.min(width - (east - west), height - (north - south)) / 2
  }
  const other = ORIENTATIONS.find((orientation) => orientation !== like.orientation)!
  const orientation = room(other) > room(like.orientation) + 1 ? other : like.orientation, left = room(orientation)
  return {
    sheet: centredAt({ ...like, orientation }, chart.inverse((west + east) / 2, (south + north) / 2)),
    fit: left < 0 ? 'no' : left < marginM(like) ? 'inMargin' : 'clear',
  }
}
