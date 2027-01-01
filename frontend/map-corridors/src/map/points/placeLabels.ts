// Where the names of the points go: beside their dots, and so that no name lies over
// another name, over a dot, or over a tool of the map. All in pixels of the map.

export interface Box { readonly left: number; readonly top: number; readonly right: number; readonly bottom: number }

/** The sides a name can be on, by the direction from its dot. */
const SIDES = {
  right: [1, 0], left: [-1, 0], top: [0, -1], bottom: [0, 1],
  topRight: [1, -1], topLeft: [-1, -1], bottomRight: [1, 1], bottomLeft: [-1, 1],
} as const
export type Side = keyof typeof SIDES
const ALL_SIDES = Object.keys(SIDES) as Side[]

/** Half of a dot with its white edge. */
export const DOT_R = 8
/** Between the dot and its name. */
const GAP = 3

export interface Named {
  readonly id: string
  readonly x: number
  readonly y: number
  readonly width: number
  readonly height: number
  /** Where the legs of the point go from it, as points on the map; the name keeps away from them. */
  readonly towards: readonly { readonly x: number; readonly y: number }[]
}

/** The room a name takes on a side of its dot, by its left upper corner from the middle of the dot. */
export function offsetOf(side: Side, { width, height }: Pick<Named, 'width' | 'height'>): { left: number; top: number } {
  const [x, y] = SIDES[side]
  // In a corner the name begins nearer: the dot is round, and further away it would look like the name of nothing.
  const reach = x && y ? DOT_R * 0.7 : DOT_R + GAP
  const along = (way: number, size: number) => (way > 0 ? reach : way < 0 ? -reach - size : -size / 2)
  return { left: along(x, width), top: along(y, height) }
}

const boxOf = (named: Named, side: Side): Box => {
  const { left, top } = offsetOf(side, named)
  return { left: named.x + left, top: named.y + top, right: named.x + left + named.width, bottom: named.y + top + named.height }
}
const overlap = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
/** How much of `a` the others cover, in square pixels. */
const covered = (a: Box, others: readonly Box[]) => others.filter((b) => overlap(a, b))
  .reduce((sum, b) => sum + (Math.min(a.right, b.right) - Math.max(a.left, b.left)) * (Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)), 0)
const isWithin = (a: Box, room: Box) => a.left >= room.left && a.right <= room.right && a.top >= room.top && a.bottom <= room.bottom

/** The sides with the one farthest from the legs first; equal ones in the order above, so the same course always looks the same. */
function sidesFor({ x, y, towards }: Named): Side[] {
  const nearness = (side: Side) => {
    const [sx, sy] = SIDES[side], length = Math.hypot(sx, sy)
    return Math.max(-1, ...towards.map((to) => {
      const away = Math.hypot(to.x - x, to.y - y)
      return away ? (sx * (to.x - x) + sy * (to.y - y)) / (length * away) : -1
    }))
  }
  // Rounded, or the smallest movement would throw a name to another side of equal worth.
  const worth = new Map(ALL_SIDES.map((side) => [side, Math.round(nearness(side) * 4)]))
  return [...ALL_SIDES].sort((a, b) => worth.get(a)! - worth.get(b)!)
}

/**
 * The side for the name of every point, in the order in which they matter: a name that finds
 * no free place is null and only its dot is drawn, until there is room in a closer view.
 * `taken` are the tools over the map and whatever else must stay readable. A name goes over
 * the edge of the map (`room`) only when it has no place inside. What is `better` left free is
 * covered rather than a name left out, and then as little as possible.
 */
export function placeLabels(points: readonly Named[], taken: readonly Box[], room: Box | null, better: readonly Box[] = []): Map<string, Side | null> {
  const dots = points.map(({ x, y }): Box => ({ left: x - DOT_R, top: y - DOT_R, right: x + DOT_R, bottom: y + DOT_R }))
  const names: Box[] = []
  return new Map(points.map((point, i) => {
    const isFree = (box: Box) => !names.some((other) => overlap(box, other)) && !taken.some((other) => overlap(box, other)) && !dots.some((dot, k) => k !== i && overlap(box, dot))
    const free = sidesFor(point).filter((side) => isFree(boxOf(point, side)))
    const inside = room ? free.filter((one) => isWithin(boxOf(point, one), room)) : free
    const cost = (one: Side) => covered(boxOf(point, one), better)
    // The first of equal ones stays, so without anything `better` free the order of the sides decides as always.
    const side = (inside.length ? inside : free).reduce<Side | null>((best, one) => (best && cost(best) <= cost(one) ? best : one), null)
    if (side) names.push(boxOf(point, side))
    return [point.id, side]
  }))
}
