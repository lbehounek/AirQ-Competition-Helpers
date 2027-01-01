// The real check of the search: on random networks it is never dearer and never cheaper than a
// plain search that knows nothing of guesses, of pruning or of the order in which states come.
// The plain search holds the rules of rules.ts once more, written down independently.

import { describe, expect, it } from 'vitest'
import { COST, MIX_PARTS, mixKind, SLIP_ROAD } from '../src/classes.ts'
import { Network, type LngLat } from '../src/index.ts'
import { findWay } from '../src/routeAlong.ts'
import { KIND_CHANGE_M, NUMBER_CHANGE_M, OFF_NUMBER, SHORT_PIECE_M } from '../src/rules.ts'

const at = (x: number, y: number): LngLat => [(1_500_000 + x) / 100_000, (5_000_000 + y) / 100_000]

/** What the plain search carries along: the kind of line it is on, and on a road the numbers it remembers. */
interface Carried { readonly layer: string; readonly numbers: readonly string[] | null }

/**
 * The cheapest way from node `from` to node `to` by trying everything (Dijkstra over node and
 * what is carried, no guess, nothing left out), Infinity when there is none.
 */
function plainSearch(network: Network, along: 'road' | 'mix', from: number, to: number): number {
  const { edges, at: edgesAt, numberSets } = network
  const partOf = (kind: number) => (along === 'mix' ? MIX_PARTS[Math.floor(kind / 16)] : { layer: 'road' as const, times: 1 })
  const ownKind = (kind: number) => (along === 'mix' ? kind % 16 : kind)
  const roadNumbers = (node: number) => new Set(edgesAt[node].flatMap((index) => (partOf(edges[index].kind).layer === 'road' ? numberSets[edges[index].numbers] : [])))
  const atEnd = roadNumbers(to), common = [...roadNumbers(from)].filter((number) => atEnd.has(number))
  const costOf = (index: number) => {
    const { kind, numbers, lengthM } = edges[index], { layer, times } = partOf(kind)
    const isOff = layer === 'road' && common.length > 0 && !numberSets[numbers].some((number) => common.includes(number))
    return lengthM * COST[layer][ownKind(kind)] * times * (isOff ? OFF_NUMBER : 1)
  }
  const step = (carried: Carried | null, index: number): { changeM: number; carried: Carried } => {
    const { kind, numbers, lengthM } = edges[index], { layer } = partOf(kind)
    const remembered = layer === 'road' && ownKind(kind) !== SLIP_ROAD && lengthM >= SHORT_PIECE_M && numberSets[numbers].length ? numberSets[numbers] : null
    if (layer !== 'road') return { changeM: carried && carried.layer !== layer ? KIND_CHANGE_M : 0, carried: { layer, numbers: null } }
    if (carried && carried.layer !== 'road') return { changeM: KIND_CHANGE_M, carried: { layer, numbers: remembered } }
    const isOtherRoad = carried?.numbers && remembered && !carried.numbers.some((number) => remembered.includes(number))
    return { changeM: isOtherRoad ? NUMBER_CHANGE_M : 0, carried: { layer, numbers: remembered ?? carried?.numbers ?? null } }
  }
  const keyOf = (node: number, carried: Carried | null) => `${node}|${carried?.layer}|${carried?.numbers?.join(';')}`
  const open = new Map<string, { node: number; carried: Carried | null; cost: number }>([[keyOf(from, null), { node: from, carried: null, cost: 0 }]])
  const done = new Set<string>()
  for (;;) {
    let best: string | null = null
    for (const [key, state] of open) if (!done.has(key) && (best === null || state.cost < open.get(best)!.cost)) best = key
    if (best === null) return Infinity
    const { node, carried, cost } = open.get(best)!
    // The first state taken out at the end is the cheapest of all that end there.
    if (node === to) return cost
    done.add(best)
    for (const index of edgesAt[node]) {
      const next = edges[index].a === node ? edges[index].b : edges[index].a, { changeM, carried: then } = step(carried, index)
      const key = keyOf(next, then), value = cost + changeM + costOf(index)
      if (value < (open.get(key)?.cost ?? Infinity)) open.set(key, { node: next, carried: then, cost: value })
    }
  }
}

/** Whether nothing but the lines that end in a node lies within reach of it: then the plain search starts as the real one does. */
const isAlone = (network: Network, node: number) =>
  network.nearest([network.nodeX[node] / 100_000, network.nodeY[node] / 100_000], 45, 40).every(({ edge }) => network.edges[edge].a === node || network.edges[edge].b === node)

describe('the search against a plain search over random networks', () => {
  // These count ways, not time. The plain search looks through all its states for every step:
  // seconds, and minutes on a computer busy with other things. The limit only catches a search that never ends.
  const SLOW = 300_000
  const NUMBERS = [undefined, undefined, '7', '16', '7;16', '607', '23721']
  /** `rounds` networks of 14 places within `width` x `height` units, each pair joined with a chance of a quarter. */
  function compare(along: 'road' | 'mix', seedOf: number, rounds: number, width: number, height: number) {
    let seed = seedOf, compared = 0
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647
    const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]
    for (let round = 0; round < rounds; round += 1) {
      const nodes = Array.from({ length: 14 }, () => [Math.floor(random() * width), Math.floor(random() * height)])
      const network = new Network()
      network.add(nodes.flatMap((_, a) => nodes.flatMap((__, b) => {
        if (a >= b || random() >= 0.25) return []
        const part = along === 'mix' ? Math.floor(random() * MIX_PARTS.length) : 3, isRoad = MIX_PARTS[part].layer === 'road'
        const kind = pick(MIX_PARTS[part].kinds), numbers = isRoad ? pick(NUMBERS) : undefined
        return [{ kind: along === 'mix' ? mixKind(part, kind) : kind, points: Int32Array.from([1_500_000 + nodes[a][0], 5_000_000 + nodes[a][1], 1_500_000 + nodes[b][0], 5_000_000 + nodes[b][1]]), ...(numbers && { numbers }) }]
      })))
      for (let from = 0; from < network.at.length; from += 1) {
        for (let to = 0; to < network.at.length; to += 1) {
          if (from === to || !isAlone(network, from) || !isAlone(network, to)) continue
          const plain = plainSearch(network, along, from, to)
          const found = findWay(network, along, at(network.nodeX[from] - 1_500_000, network.nodeY[from] - 5_000_000), at(network.nodeX[to] - 1_500_000, network.nodeY[to] - 5_000_000))
          if (plain === Infinity) expect(found).toBeNull()
          else expect(found!.costM).toBeCloseTo(plain, 3)
          compared += 1
        }
      }
    }
    return compared
  }
  // Places 0.7 to 6 km apart: most pieces are long enough for their number to be remembered.
  it('along roads with numbers, between villages', () => { expect(compare('road', 7, 40, 9000, 6000)).toBeGreaterThan(2000) }, SLOW)
  // Places up to 700 m apart: pieces under 300 m, whose numbers are passed over.
  it('along roads with numbers, in a town', () => { expect(compare('road', 11, 40, 900, 600)).toBeGreaterThan(1000) }, SLOW)
  it('along a combination of lines', () => { expect(compare('mix', 13, 40, 9000, 6000)).toBeGreaterThan(2000) }, SLOW)
  it('along a combination of short pieces', () => { expect(compare('mix', 17, 40, 1800, 1200)).toBeGreaterThan(1000) }, SLOW)
})

describe('the prices of the lines', () => {
  // The guess of the search is the straight line: a metre cheaper than 1 would make it say too much.
  it('are never below 1', () => {
    for (const costs of Object.values(COST)) for (const cost of costs) expect(cost).toBeGreaterThanOrEqual(1)
    for (const { times } of MIX_PARTS) expect(times).toBeGreaterThanOrEqual(1)
    expect(OFF_NUMBER).toBeGreaterThanOrEqual(1)
  })
})
