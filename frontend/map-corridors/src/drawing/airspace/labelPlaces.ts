// Where the name of an area is written. The map library writes it once in every tile an
// area reaches into, so a large one had its name on the screen six times (2026-12-31).
import type { Airspace, LngLat } from '@airq/shared-route-network'

/** The part of the world on the screen: west, south, east, north. */
export type View = readonly [west: number, south: number, east: number, north: number]

type Ring = readonly (readonly [number, number])[]

/** The part of a ring on one side of a meridian (`axis` 0) or a parallel (1). */
function cut(ring: Ring, axis: 0 | 1, limit: number, keepsLarger: boolean): Ring {
  const isIn = (place: readonly [number, number]) => (keepsLarger ? place[axis] >= limit : place[axis] <= limit)
  return ring.flatMap((b, i) => {
    const a = ring[(i || ring.length) - 1], part = (limit - a[axis]) / (b[axis] - a[axis])
    const crossing = isIn(a) === isIn(b) ? [] : [[a[0] + (b[0] - a[0]) * part, a[1] + (b[1] - a[1]) * part] as const]
    return isIn(b) ? [...crossing, b] : crossing
  })
}

/** The part of an area that is on the screen, without a repeated last corner; empty when none is. */
function inView(ring: Ring, [west, south, east, north]: View): Ring {
  const [first, last] = [ring[0], ring.at(-1)!]
  const open = first[0] === last[0] && first[1] === last[1] ? ring.slice(0, -1) : ring
  return cut(cut(cut(cut(open, 0, west, true), 0, east, false), 1, south, true), 1, north, false)
}

/** So many lines are laid across an area to find where it is wide. */
const ACROSS = 9

/**
 * The middle of the widest place of a shape, with that width: it is always inside, unlike
 * the centre of a shape that bends, and a name written along the line has the most room.
 */
function widest(ring: Ring): { at: LngLat; width: number; east: LngLat; west: LngLat } | null {
  if (ring.length < 3) return null
  const lats = ring.map(([, lat]) => lat), south = Math.min(...lats), height = Math.max(...lats) - south
  let best: { at: LngLat; width: number; east: LngLat; west: LngLat } | null = null
  // From the middle outwards, so that of equally wide places the one in the middle wins.
  const parts = Array.from({ length: ACROSS }, (_, i) => (i + 1) / (ACROSS + 1)).sort((a, b) => Math.abs(a - 0.5) - Math.abs(b - 0.5))
  for (const part of parts) {
    const lat = south + height * part
    const crossings = ring.flatMap((b, i) => {
      const a = ring[(i || ring.length) - 1]
      return a[1] > lat === b[1] > lat ? [] : [a[0] + ((b[0] - a[0]) * (lat - a[1])) / (b[1] - a[1])]
    }).sort((a, b) => a - b)
    for (let i = 0; i + 1 < crossings.length; i += 2) {
      const width = crossings[i + 1] - crossings[i]
      if (width > (best?.width ?? 0) * 1.001) best = { at: [(crossings[i] + crossings[i + 1]) / 2, lat], width, east: [crossings[i + 1], lat], west: [crossings[i], lat] }
    }
  }
  return best
}

/**
 * One place for the name of every area on the screen, inside the part of it that is there.
 * Areas with the same text (one can consist of two parts) get one name, in the wider part.
 *
 * Where `isBeside` says so for an area and the width of its widest place in degrees, the
 * name is to be written next to the area and not over it: the place is the eastern end of
 * that widest place and `beside` is 'east', or, when less than `roomEast` degrees are left
 * from there to the edge of the screen and the name would run off it, the western end and 'west'.
 */
export type Beside = '' | 'east' | 'west'
export function labelPlaces(
  areas: readonly Airspace[], view: View, textOf: (area: Airspace) => string, isBeside: (area: Airspace, width: number) => boolean = () => false, roomEast = 0,
): { area: Airspace; at: LngLat; beside: Beside }[] {
  const places = new Map<string, { area: Airspace; at: LngLat; width: number; east: LngLat; west: LngLat }>()
  for (const area of areas) {
    const place = widest(inView(area.ring, view)), text = textOf(area)
    if (place && place.width > (places.get(text)?.width ?? 0)) places.set(text, { area, ...place })
  }
  return [...places.values()].map(({ area, at, width, east, west }) => {
    if (!isBeside(area, width)) return { area, at, beside: '' as const }
    return view[2] - east[0] < roomEast ? { area, at: west, beside: 'west' as const } : { area, at: east, beside: 'east' as const }
  })
}

/**
 * The names in the order the map writes them; where two meet, it writes the earlier one. The
 * small prohibited areas with their name beside them come first, before the marked ones: a
 * prohibited area must never be the one without a name (LKP12 beside a control zone the
 * course crosses), and the restricted area around Prague Castle has its name where the castle
 * is and would either cover the castle or leave it nameless (2027-01-02).
 */
export function namesInOrder<Name extends { area: Airspace; beside: Beside }>(names: readonly Name[], isMarked: (area: Airspace) => boolean): Name[] {
  const rank = (name: Name) => (name.beside ? 0 : isMarked(name.area) ? 1 : 2)
  return names.map((name, at) => ({ name, at })).sort((a, b) => rank(a.name) - rank(b.name) || a.at - b.at).map(({ name }) => name)
}
