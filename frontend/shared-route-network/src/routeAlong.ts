import { COST } from './classes.ts'
import { distanceM } from './distance.ts'
import { toLngLat, type LngLat, type Network, type Snap } from './network.ts'

/** A leg from one point to another. `gapM`: how much of it, at both ends, follows nothing. */
export interface Leg { points: LngLat[]; gapM: number }

/** A line may start this far from the turning point; the rest is flown straight. */
const REACH_M = 4000
/** Flying straight to the line costs this many times more than along it. */
const GAP_COST = 3
/** How many lines around each point are tried. */
const TRIED = 12

/** The straight leg, for comparison and when there is nothing to follow. */
export const straightLeg = (from: LngLat, to: LngLat): Leg => ({ points: [from, to], gapM: 0 })

/** A step of the way back: the edge taken, and whether from its start to its end. */
interface Step { from: number; edge: number; forward: boolean }

/**
 * The best way from one point to the other along the lines of one layer (A*), or null
 * when they do not lead there. Directions of roads are ignored: this is for aircraft.
 */
export function routeAlong(network: Network, layer: keyof typeof COST, from: LngLat, to: LngLat): Leg | null {
  const starts = network.nearest(from, REACH_M, TRIED), ends = network.nearest(to, REACH_M, TRIED)
  if (!starts.length || !ends.length) return null
  const { edges, nodeX, nodeY, at } = network
  const costOf = (kind: number) => COST[layer][kind] ?? 2
  const goalX = to[0] * 100_000, goalY = to[1] * 100_000
  const guess = (node: number) => network.metres(nodeX[node], nodeY[node], goalX, goalY)

  let best = Infinity
  let result: { start: Snap; end: Snap; node: number | null } | null = null
  // Both ends on one line: straight along it, without any node.
  for (const start of starts) {
    for (const end of ends) {
      if (start.edge !== end.edge) continue
      const cost = (start.gapM + end.gapM) * GAP_COST + Math.abs(start.alongM - end.alongM) * costOf(edges[start.edge].kind)
      if (cost < best) { best = cost; result = { start, end, node: null } }
    }
  }

  const cost = new Map<number, number>()
  const came = new Map<number, Step | Snap>()
  const queue = new Heap()
  const reach = (node: number, value: number, how: Step | Snap) => {
    if (value >= (cost.get(node) ?? Infinity)) return
    cost.set(node, value); came.set(node, how)
    queue.push(node, value + guess(node))
  }
  for (const start of starts) {
    const edge = edges[start.edge], factor = costOf(edge.kind)
    reach(edge.a, start.gapM * GAP_COST + start.alongM * factor, start)
    reach(edge.b, start.gapM * GAP_COST + (edge.lengthM - start.alongM) * factor, start)
  }
  const arrivals = new Map<number, Array<{ end: Snap; cost: number }>>()
  for (const end of ends) {
    const edge = edges[end.edge], factor = costOf(edge.kind)
    for (const [node, along] of [[edge.a, end.alongM], [edge.b, edge.lengthM - end.alongM]] as const) {
      arrivals.set(node, [...(arrivals.get(node) ?? []), { end, cost: along * factor + end.gapM * GAP_COST }])
    }
  }
  const done = new Set<number>()
  for (let top = queue.pop(); top && top.rank < best; top = queue.pop()) {
    const { node } = top
    if (done.has(node)) continue
    done.add(node)
    const here = cost.get(node)!
    for (const arrival of arrivals.get(node) ?? []) {
      if (here + arrival.cost < best) { best = here + arrival.cost; result = { start: starts[0], end: arrival.end, node } }
    }
    for (const index of at[node]) {
      const edge = edges[index], forward = edge.a === node
      reach(forward ? edge.b : edge.a, here + edge.lengthM * costOf(edge.kind), { from: node, edge: index, forward })
    }
  }
  if (!result) return null

  // Put the way together from its end.
  const pieces: LngLat[][] = []
  let { start } = result
  const { end, node } = result
  if (node === null) pieces.push(between(network, start, end))
  else {
    pieces.push(toEnd(network, end, node).reverse())
    let current = node
    for (let how = came.get(current)!; ; how = came.get(current)!) {
      if (!('from' in how)) { start = how; pieces.push(toEnd(network, how, current)); break }
      const line = pointsOf(edges[how.edge].points)
      pieces.push(how.forward ? line : line.reverse())
      current = how.from
    }
  }
  const points: LngLat[] = [from]
  for (const point of [...pieces.reverse().flat(), to]) {
    const last = points[points.length - 1]
    if (point[0] !== last[0] || point[1] !== last[1]) points.push(point)
  }
  // Shown to the user, so not in the flat metres of the search.
  const gapOf = (place: LngLat, { x, y }: Snap) => distanceM([place, toLngLat(x, y)])
  return { points, gapM: gapOf(from, start) + gapOf(to, end) }
}

function pointsOf(points: Int32Array): LngLat[] {
  return Array.from({ length: points.length / 2 }, (_, i) => toLngLat(points[2 * i], points[2 * i + 1]))
}

/** The part of an edge from a place on it to one of its ends. */
function toEnd(network: Network, snap: Snap, node: number): LngLat[] {
  const edge = network.edges[snap.edge], line = pointsOf(edge.points), here = toLngLat(snap.x, snap.y)
  // A loop starts and ends in one node; the shorter side is the way that was counted.
  const forward = edge.a === edge.b ? snap.alongM > edge.lengthM / 2 : edge.b === node
  return forward ? [here, ...line.slice(snap.segment + 1)] : [here, ...line.slice(0, snap.segment + 1).reverse()]
}

/** The part of one edge between two places on it. */
function between(network: Network, start: Snap, end: Snap): LngLat[] {
  const line = pointsOf(network.edges[start.edge].points)
  const [first, second] = start.alongM <= end.alongM ? [start, end] : [end, start]
  const part = [toLngLat(first.x, first.y), ...line.slice(first.segment + 1, second.segment + 1), toLngLat(second.x, second.y)]
  return first === start ? part : part.reverse()
}

/** A binary heap: the node with the lowest rank first. */
class Heap {
  private readonly items: Array<{ node: number; rank: number }> = []

  push(node: number, rank: number) {
    const { items } = this
    let i = items.push({ node, rank }) - 1
    for (let up = (i - 1) >> 1; i > 0 && items[up].rank > items[i].rank; up = (i - 1) >> 1) {
      [items[up], items[i]] = [items[i], items[up]]
      i = up
    }
  }

  pop() {
    const { items } = this
    const top = items[0], last = items.pop()
    if (!items.length || !last) return top
    items[0] = last
    for (let i = 0; ;) {
      let low = i
      for (const down of [2 * i + 1, 2 * i + 2]) if (down < items.length && items[down].rank < items[low].rank) low = down
      if (low === i) return top;
      [items[low], items[i]] = [items[i], items[low]]
      i = low
    }
  }
}
