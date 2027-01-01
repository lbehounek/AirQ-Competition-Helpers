import { lineKind, type Layer } from './classes.ts'
import { boxAround, isInside, jointsAt, numbersAt, searchMarginKm, type Box, type Joint } from './ends.ts'
import { Heap } from './heap.ts'
import { placeKey, toLngLat, type LngLat, type Network } from './network.ts'
import { rulesOf, type Rules } from './rules.ts'

/** A leg from one point to another: the places it leads through, the two points first and last. */
export interface Leg { points: LngLat[] }

/** The straight leg, for comparison and when there is nothing to follow. */
export const straightLeg = (from: LngLat, to: LngLat): Leg => ({ points: [from, to] })

/** A step of the way back: the state before it, the edge taken, and whether from its start to its end. */
interface Step { readonly from: number; readonly edge: number; readonly forward: boolean }

/** A found way: what it costs, where it begins and ends, and the whole edges between, null when both are on one edge. */
interface Way { readonly costM: number; readonly start: Joint; readonly end: Joint; readonly via: { readonly first: number; readonly last: number; readonly steps: readonly Step[] } | null }

/**
 * A found way as a leg. `turnDeg` is the sharpest turn it takes at a fork or a crossing of lines
 * that are no roads, 0 when it passes none (`turnAt`). `kinds` are the classes of the lines it
 * runs on. `costM` is what the search paid for it, in its own metres; the tests compare it
 * with a plain search.
 */
export interface FoundLeg extends Leg { turnDeg: number; kinds: number[]; costM: number }

/**
 * Limits of a search. `marginKm`: the room around the leg. `maxTurnDeg`: no fork of lines
 * that are no roads is taken with a sharper turn than this. With it the way found is no
 * longer sure to be the cheapest one that obeys it: a node is reached from one side only.
 * So it is for a second attempt, after the cheapest way of all turned back (legOptions.ts).
 */
export interface WayLimits { readonly marginKm?: number; readonly maxTurnDeg?: number | null }

/**
 * The best way from one point to the other along the lines of one layer, or of a combined
 * network, and null when the lines do not lead there or one of the points does not lie on
 * a line (ends.ts). Directions of roads are ignored: this is for aircraft.
 *
 * The way stays inside the rectangle of the two points with `marginKm` around it, so it is
 * the same whatever else has been loaded into the network before. Until 2027-01-01 it was not
 * bounded: a leg without a way got one of 52 km once its neighbourhood had been loaded.
 */
export function findWay(network: Network, along: Layer | 'mix', from: LngLat, to: LngLat, limits: WayLimits = {}): FoundLeg | null {
  // Always searched from the western point to the eastern one, and turned round afterwards: the
  // way back is then the same way, also between two ways of one price and in the search without
  // turns, which is not exact. Searched as asked, 14 of 150 legs along power lines and 12 along
  // rivers were offered one way round only (review of 2027-01-01).
  if (isEastOf(from, to)) {
    const found = findWay(network, along, to, from, limits)
    return found && { ...found, points: [...found.points].reverse() }
  }
  const { marginKm = searchMarginKm(from, to), maxTurnDeg = null } = limits
  const box = boxAround(from, to, marginKm)
  const starts = jointsAt(network, along, from, box), ends = jointsAt(network, along, to, box)
  if (!starts.length || !ends.length) return null
  const atEnd = numbersAt(network, along, ends)
  const common = new Set([...numbersAt(network, along, starts)].filter((number) => atEnd.has(number)))
  const way = cheapestWay(network, rulesOf(network, along, common), starts, ends, to, box, maxTurnDeg === null ? null : { along, maxTurnDeg, ends: [from, to] })
  return way && drawnLine(network, along, from, to, way)
}

/** Whether the first of two places lies to the east of the second, or at the same longitude to the north of it. */
export const isEastOf = (one: LngLat, other: LngLat): boolean => one[0] > other[0] || (one[0] === other[0] && one[1] > other[1])

/** `findWay` as a plain leg. */
export function routeAlong(network: Network, along: Layer | 'mix', from: LngLat, to: LngLat, marginKm = searchMarginKm(from, to)): Leg | null {
  const found = findWay(network, along, from, to, { marginKm })
  return found && { points: found.points }
}

/** Whether a line is a road, on which a sharp turn is what the road does. */
const isRoadIn = (along: Layer | 'mix', kind: number): boolean => { const { layer } = lineKind(along, kind); return layer === 'road' || layer === 'lane' }

/** The heading of a way at a fork is that of so much of it before the fork, and of so much of the edge it leaves by. */
const HEADING_M = 100
/**
 * A fork nearer than this to one of the two points of the leg is not judged: so little of the
 * way lies on one side of it that its heading says nothing, and a point put on a junction may
 * leave it in any direction. By the distance to the points and not by the length of the way
 * so far, which only one end of a way knows: judged that way, a leg was offered in one
 * direction and refused in the other (review of 2027-01-01).
 */
const NEAR_POINT_M = 50

/** The place `metres` along a line given as x, y, x, y…, or its end when it is shorter, and how far along that is. */
function placeAlong(network: Network, places: ArrayLike<number>, metres: number): { x: number; y: number; alongM: number } {
  let alongM = 0
  for (let i = 2; i < places.length; i += 2) {
    const pieceM = network.metres(places[i - 2], places[i - 1], places[i], places[i + 1])
    if (alongM + pieceM >= metres && pieceM > 0) {
      const part = (metres - alongM) / pieceM
      return { x: places[i - 2] + (places[i] - places[i - 2]) * part, y: places[i - 1] + (places[i + 1] - places[i - 1]) * part, alongM: metres }
    }
    alongM += pieceM
  }
  return { x: places[places.length - 2], y: places[places.length - 1], alongM }
}

/**
 * By how many degrees a way turns at a place: `back` is the way it came, `on` the edge it
 * leaves by, both as x, y, x, y… beginning in the place.
 *
 * This is where a way turns back: it takes a fork the wrong way round, as no train could, or
 * goes into a substation on one line and out on the other. Only forks of lines that are no
 * roads are judged (`isFork`). A hairpin of a road, a meander of a river and a road that
 * turns at a crossroads are what the line really does: judged all along the line, 19 of 118
 * honest road legs were refused, at forks only none of 460.
 *
 * The search and the check of the found way both use this one measure. With two (the first
 * 100 m of each edge in the search, 100 m of the drawn way in the check) a way found under
 * "no sharp turn" was still refused for one: all three long combined legs that were tried.
 */
function turnAt(network: Network, back: ArrayLike<number>, on: ArrayLike<number>): number {
  const before = placeAlong(network, back, HEADING_M), after = placeAlong(network, on, HEADING_M)
  if (!before.alongM || !after.alongM) return 0
  // In metres: a unit to the east is shorter than one to the north.
  const inX = (back[0] - before.x) * network.kx, inY = (back[1] - before.y) * network.ky
  const outX = (after.x - on[0]) * network.kx, outY = (after.y - on[1]) * network.ky
  const size = Math.hypot(inX, inY) * Math.hypot(outX, outY)
  return size ? Math.acos(Math.min(1, Math.max(-1, (inX * outX + inY * outY) / size))) * (180 / Math.PI) : 0
}

/** The two points of a leg, for the forks that are judged between them. */
type Ends = readonly [from: LngLat, to: LngLat]

/**
 * Whether a way that comes to `node` by one edge and leaves it by another passes a fork there
 * that is judged: more lines meet, not only roads, and none of the two points is near.
 */
function isFork(network: Network, along: Layer | 'mix', ends: Ends, before: number, node: number, after: number): boolean {
  const { at, edges, nodeX, nodeY } = network
  if (at[node].length < 3 || (isRoadIn(along, edges[before].kind) && isRoadIn(along, edges[after].kind))) return false
  return ends.every(([lng, lat]) => network.metres(nodeX[node], nodeY[node], lng * 100_000, lat * 100_000) >= NEAR_POINT_M)
}

/**
 * The cheapest way from one of `starts` to one of `ends` (A*), null when there is none.
 *
 * A state is a place and what the way carries there (rules.ts). The straight line to the
 * end is the guess: no metre costs less than 1 and no change less than nothing, so it never
 * says too much and the first way that cannot be beaten is the best one.
 *
 * `noTurn` forbids taking a fork with a sharper turn than it says, see `WayLimits`. A place
 * is a node, but with `noTurn` an edge and the direction it was passed in: whether a way may
 * go on from a node then depends on where it came from, and with the node alone the first
 * way to reach a node shut out a dearer one that could have turned there (a river way was
 * found one way round and not the other, review of 2027-01-01).
 */
function cheapestWay(
  network: Network, rules: Rules, starts: readonly Joint[], ends: readonly Joint[], to: LngLat, box: Box,
  noTurn: { readonly along: Layer | 'mix'; readonly maxTurnDeg: number; readonly ends: Ends } | null,
): Way | null {
  const { edges, nodeX, nodeY, at } = network
  const { carriedValues, maxChangeM } = rules
  const goalX = to[0] * 100_000, goalY = to[1] * 100_000
  let best = Infinity
  let result: { start?: Joint; end: Joint; state: number | null } | null = null
  // Both ends on one line: straight along it, without any node.
  for (const start of starts) {
    for (const end of ends) {
      if (start.snap.edge !== end.snap.edge) continue
      const cost = start.costM + end.costM + Math.abs(start.snap.alongM - end.snap.alongM) * rules.factor(edges[start.snap.edge])
      if (cost < best) { best = cost; result = { start, end, state: null } }
    }
  }

  // Only at a node where a turn can be forbidden: more than two lines, and not roads alone.
  // Everywhere else the node is the place, as without `noTurn`; in a combination nine nodes of
  // ten are crossings of roads, and a leg of 480 km took 10.8 s with an edge as the place at each.
  const judged = new Map<number, boolean>()
  const isJudged = (node: number) => {
    let known = judged.get(node)
    if (known === undefined) {
      known = at[node].length > 2 && at[node].some((index) => !isRoadIn(noTurn!.along, edges[index].kind))
      judged.set(node, known)
    }
    return known
  }
  // Places that are edges come after all the nodes.
  const placeOf = (index: number, forward: boolean, head: number) => (noTurn && isJudged(head) ? at.length + 2 * index + (forward ? 1 : 0) : head)
  const nodeOf = (place: number) => {
    if (place < at.length) return place
    const edge = edges[Math.floor((place - at.length) / 2)]
    return (place - at.length) % 2 ? edge.b : edge.a
  }
  const cost = new Map<number, number>()
  const came = new Map<number, Step | Joint>()
  // The cheapest any way has reached a place, whatever it carries. A state dearer than that by
  // a whole change can never win: the cheaper one goes the same way on and pays one change at
  // most before the two carry the same. Without this a leg of 125 km took 7.7 s instead of 0.2.
  const cheapest = new Map<number, number>()
  const queue = new Heap()
  const reach = (place: number, carried: number, value: number, how: Step | Joint) => {
    const state = place * carriedValues + carried, node = nodeOf(place)
    if (value >= (cost.get(state) ?? Infinity)) return
    const known = cheapest.get(place) ?? Infinity
    if (value >= known + maxChangeM && known < Infinity) return
    if (value < known) cheapest.set(place, value)
    cost.set(state, value); came.set(state, how)
    queue.push(state, value + network.metres(nodeX[node], nodeY[node], goalX, goalY))
  }
  for (const start of starts) {
    const { snap } = start, edge = edges[snap.edge], factor = rules.factor(edge), carried = rules.after(0, edge)
    reach(placeOf(snap.edge, false, edge.a), carried, start.costM + snap.alongM * factor, start)
    reach(placeOf(snap.edge, true, edge.b), carried, start.costM + (edge.lengthM - snap.alongM) * factor, start)
  }
  // What the rest of the way costs from each node an end can be reached from, but for the change onto its edge.
  const arrivals = new Map<number, Array<{ end: Joint; costM: number }>>()
  for (const end of ends) {
    const { snap } = end, edge = edges[snap.edge], factor = rules.factor(edge)
    for (const [node, alongM] of [[edge.a, snap.alongM], [edge.b, edge.lengthM - snap.alongM]] as const) {
      arrivals.set(node, [...(arrivals.get(node) ?? []), { end, costM: alongM * factor + end.costM }])
    }
  }
  const done = new Set<number>()
  for (let state = queue.pop(); state !== undefined && queue.rank < best; state = queue.pop()) {
    if (done.has(state)) continue
    done.add(state)
    const carried = state % carriedValues, node = nodeOf((state - carried) / carriedValues), here = cost.get(state)!
    const how = came.get(state)!, before = 'from' in how ? how.edge : how.snap.edge
    // The way behind this state is put together only when a fork asks for it, and then once.
    let back: number[] | null = null
    const isTurnBack = (after: number, on: () => ArrayLike<number>): boolean => {
      if (!noTurn || !isFork(network, noTurn.along, noTurn.ends, before, node, after)) return false
      back ??= wayBehind(network, came, state, node)
      return turnAt(network, back, on()) > noTurn.maxTurnDeg
    }
    for (const { end, costM } of arrivals.get(node) ?? []) {
      if (isTurnBack(end.snap.edge, () => reversed(toNode(network, end, node)))) continue
      const total = here + rules.changeM(carried, edges[end.snap.edge]) + costM
      if (total < best) { best = total; result = { end, state } }
    }
    for (const index of at[node]) {
      const edge = edges[index], forward = edge.a === node, next = forward ? edge.b : edge.a
      // An edge that leaves the area may not be loaded the next time, so it is never used.
      if (!isInside(box, nodeX[next], nodeY[next]) || isTurnBack(index, () => (forward ? edge.points : reversed(edge.points)))) continue
      reach(placeOf(index, forward, next), rules.after(carried, edge), here + rules.changeM(carried, edge) + edge.lengthM * rules.factor(edge), { from: state, edge: index, forward })
    }
  }
  if (!result) return null
  if (result.state === null) return { costM: best, start: result.start!, end: result.end, via: null }

  // The steps are known from the end back to the start.
  const steps: Step[] = []
  const nodeOfState = (state: number) => nodeOf((state - (state % carriedValues)) / carriedValues)
  let state = result.state
  for (let how = came.get(state)!; ; how = came.get(state)!) {
    if (!('from' in how)) return { costM: best, start: how, end: result.end, via: { first: nodeOfState(state), last: nodeOfState(result.state), steps: steps.reverse() } }
    steps.push(how)
    state = how.from
  }
}

/**
 * The way that led to a state of the search, backwards from its node, as x, y, x, y…: at
 * least HEADING_M of it, or all of it back to where it began.
 */
function wayBehind(network: Network, came: ReadonlyMap<number, Step | Joint>, state: number, node: number): number[] {
  const { edges } = network, back: number[] = [network.nodeX[node], network.nodeY[node]]
  let lengthM = 0, at = node
  for (let how = came.get(state)!; lengthM < HEADING_M; how = came.get((how as Step).from)!) {
    const isStart = !('from' in how)
    const places = isStart ? reversed(toNode(network, how as Joint, at)) : (how as Step).forward ? reversed(edges[(how as Step).edge].points) : edges[(how as Step).edge].points
    for (let i = 2; i < places.length; i += 2) back.push(places[i], places[i + 1])
    if (isStart) break
    const step = how as Step
    lengthM += edges[step.edge].lengthM
    at = step.forward ? edges[step.edge].a : edges[step.edge].b
  }
  return back
}

/** Places x, y, x, y… in the opposite order. */
function reversed(places: ArrayLike<number>): number[] {
  const back: number[] = []
  for (let i = places.length - 2; i >= 0; i -= 2) back.push(places[i], places[i + 1])
  return back
}

/** The part of an edge from a place on it to one of its ends, as x, y, x, y… with the place first. */
function toNode(network: Network, { snap }: Joint, node: number): number[] {
  const edge = network.edges[snap.edge], { points } = edge, cut = 2 * snap.segment + 2
  // A loop starts and ends in one node; the shorter side is the way that was counted.
  const forward = edge.a === edge.b ? snap.alongM > edge.lengthM / 2 : edge.b === node
  return [snap.x, snap.y, ...(forward ? points.subarray(cut) : reversed(points.subarray(0, cut)))]
}

/** The part of one edge between two places on it, both included. */
function between(network: Network, start: Joint, end: Joint): number[] {
  const { points } = network.edges[start.snap.edge]
  const [first, second] = start.snap.alongM <= end.snap.alongM ? [start.snap, end.snap] : [end.snap, start.snap]
  const part = [first.x, first.y, ...points.subarray(2 * first.segment + 2, 2 * second.segment + 2), second.x, second.y]
  return first === start.snap ? part : reversed(part)
}

/** The end of a followed line, backwards from its last place as x, y, x, y…: at least HEADING_M of it, or all there is. */
function lastStretch(network: Network, followed: readonly number[]): number[] {
  const back = [followed[followed.length - 2], followed[followed.length - 1]]
  for (let i = followed.length - 4, lengthM = 0; i >= 0 && lengthM < HEADING_M; i -= 2) {
    lengthM += network.metres(followed[i], followed[i + 1], followed[i + 2], followed[i + 3])
    back.push(followed[i], followed[i + 1])
  }
  return back
}

/**
 * Whether place `i` of a followed line is there only because a long edge was cut in it
 * (cut.ts): the cut added it, and the line goes straight through. A cut where the way turns
 * onto another line, as in a combination, is a place of the way and stays.
 */
function isCutOnly(network: Network, followed: readonly number[], i: number): boolean {
  if (!network.cutPlaces.has(placeKey(followed[2 * i], followed[2 * i + 1]))) return false
  const x = followed[2 * i], y = followed[2 * i + 1]
  // Its neighbours; where two pieces of the way meet, the place itself comes twice.
  let before = i - 1, after = i + 1
  while (before > 0 && followed[2 * before] === x && followed[2 * before + 1] === y) before -= 1
  while (after < followed.length / 2 - 1 && followed[2 * after] === x && followed[2 * after + 1] === y) after += 1
  const ax = followed[2 * before], ay = followed[2 * before + 1], dx = followed[2 * after] - ax, dy = followed[2 * after + 1] - ay
  // How far the place lies beside the straight line between its neighbours, in units: rounding moved it by less than one.
  const beside = Math.abs((x - ax) * dy - (y - ay) * dx) / (Math.hypot(dx, dy) || 1)
  return beside <= 1
}

/**
 * The line of a leg along a found way. It begins and ends exactly in the two points and
 * takes up the followed line at its next place, not at the foot of the point on it: the
 * foot made a stub of up to 25 m straight across the road. Places of the line nearer to the
 * foot than the point is far from the line are left out as well, or a point beside the
 * line would join it at a right angle. So the leg never leaves the line by more than the
 * point itself lies beside it.
 */
function drawnLine(network: Network, along: Layer | 'mix', from: LngLat, to: LngLat, way: Way): FoundLeg {
  const { edges } = network, { start, end, via } = way
  // The followed line from foot to foot, piece by piece, each as x, y, x, y… A place where two
  // pieces meet comes twice. `node` is where a piece ends, and `edge` what it is a part of.
  const pieces: Array<{ places: ArrayLike<number>; edge: number; node?: number }> = via
    ? [
      { places: toNode(network, start, via.first), edge: start.snap.edge, node: via.first },
      ...via.steps.map(({ edge, forward }) => ({ places: forward ? edges[edge].points : reversed(edges[edge].points), edge, node: forward ? edges[edge].b : edges[edge].a })),
      { places: reversed(toNode(network, end, via.last)), edge: end.snap.edge },
    ]
    : [{ places: between(network, start, end), edge: start.snap.edge }]
  const followed: number[] = []
  let turnDeg = 0
  pieces.forEach(({ places, edge, node }, i) => {
    for (let k = 0; k < places.length; k += 2) followed.push(places[k], places[k + 1])
    if (node === undefined) return
    const next = pieces[i + 1], back = lastStretch(network, followed)
    // The same measure the search itself uses when it is told not to turn.
    if (isFork(network, along, [from, to], edge, node, next.edge)) turnDeg = Math.max(turnDeg, turnAt(network, back, next.places))
  })
  const count = followed.length / 2
  // How far along the followed line each place is.
  const alongM = [0]
  for (let i = 1; i < count; i += 1) alongM.push(alongM[i - 1] + network.metres(followed[2 * i - 2], followed[2 * i - 1], followed[2 * i], followed[2 * i + 1]))
  const lengthM = alongM[count - 1]
  const points: LngLat[] = [from]
  for (let i = 1; i < count - 1; i += 1) {
    if (alongM[i] <= start.snap.gapM || lengthM - alongM[i] <= end.snap.gapM || isCutOnly(network, followed, i)) continue
    const place = toLngLat(followed[2 * i], followed[2 * i + 1]), last = points[points.length - 1]
    if (place[0] !== last[0] || place[1] !== last[1]) points.push(place)
  }
  const last = points[points.length - 1]
  if (points.length === 1 || last[0] !== to[0] || last[1] !== to[1]) points.push(to)
  return { points, turnDeg, kinds: [...new Set(pieces.map(({ edge }) => edges[edge].kind))], costM: way.costM }
}
