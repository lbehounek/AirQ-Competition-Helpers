// Where the names of the points stand on the printed page. The map library can only write a
// name above its point, where it lies on the course line as often as not; here every name
// gets a white plate beside its point, on the side the course does not leave by.

/** A point of the course on the page, in any one unit, with the places its legs lead to. */
export interface NamedSpot {
  name: string
  x: number
  y: number
  towards: readonly (readonly [x: number, y: number])[]
}

/** A plate with a name: its upper left corner and its size. */
export interface NamePlate { name: string; x: number; y: number; width: number; height: number }

interface Box { x: number; y: number; width: number; height: number }

const overlap = (a: Box, b: Box) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
const within = (inner: Box, outer: Box) => inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.width <= outer.x + outer.width && inner.y + inner.height <= outer.y + outer.height

/** Whether the straight line from `a` to `b` touches the box: the part of the line inside it, cut side by side (Liang and Barsky). */
function crosses([ax, ay]: readonly [number, number], [bx, by]: readonly [number, number], box: Box): boolean {
  let from = 0, to = 1
  const sides = [[ax - bx, ax - box.x], [bx - ax, box.x + box.width - ax], [ay - by, ay - box.y], [by - ay, box.y + box.height - ay]]
  for (const [along, room] of sides) {
    // Parallel to this side: outside it for good, or never cut by it.
    if (along === 0) { if (room < 0) return false; continue }
    if (along < 0) from = Math.max(from, room / along); else to = Math.min(to, room / along)
    if (from > to) return false
  }
  return true
}

/** The eight sides a plate can stand on: beside the point first, as names stand on the screen. */
const SIDES: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, -1], [0, 1], [1, -1], [-1, -1], [1, 1], [-1, 1]]

/**
 * A plate for every name. Each stands `gap` from the middle of its point, on the first side
 * where it lies on the map (`frame`), covers no other point or plate and is crossed by no
 * leg; when there is no such side, on the one that breaks the least important of those
 * rules. The points choose in their order, so the same course is always printed the same.
 */
export function placeNames(spots: readonly NamedSpot[], sizeOf: (name: string) => { width: number; height: number }, gap: number, frame: Box): NamePlate[] {
  const discs = spots.map(({ x, y }) => ({ x: x - gap * 0.8, y: y - gap * 0.8, width: gap * 1.6, height: gap * 1.6 }))
  const legs = spots.flatMap(({ x, y, towards }) => towards.map((to) => [[x, y], to] as const))
  const placed: NamePlate[] = []
  spots.forEach((spot, index) => {
    const { width, height } = sizeOf(spot.name)
    const choices = SIDES.map(([sideX, sideY], order) => {
      const box = { x: spot.x + sideX * (gap + width / 2) - width / 2, y: spot.y + sideY * (gap + height / 2) - height / 2, width, height }
      const cost = (within(box, frame) ? 0 : 1000)
        + (placed.some((other) => overlap(box, other)) || discs.some((disc, i) => i !== index && overlap(box, disc)) ? 100 : 0)
        + (legs.some(([from, to]) => crosses(from, to, box)) ? 10 : 0)
      return { box, cost: cost + order / 100 }
    })
    const best = choices.reduce((a, b) => (b.cost < a.cost ? b : a))
    placed.push({ name: spot.name, ...best.box })
  })
  return placed
}
