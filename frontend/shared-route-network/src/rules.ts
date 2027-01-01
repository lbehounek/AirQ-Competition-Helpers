import { lineKind, SLIP_ROAD, type Layer, type LineKind } from './classes.ts'
import type { Edge, Network } from './network.ts'

/**
 * Going on along a road of another number costs as much as this many metres. It halves the
 * number of changes of road on a leg; a person draws along one road as long as it leads there.
 */
export const NUMBER_CHANGE_M = 300
/**
 * The number of a piece shorter than this, or of a slip road, is neither charged nor
 * remembered. Charged raw, a 40 m piece with a wrong tag and a roundabout numbered after
 * the road crossing it made a leg along I/22 leave its road.
 */
export const SHORT_PIECE_M = 300
/**
 * When both ends of a leg lie on a road of one number, a metre of any other road costs this
 * many times more. It keeps a leg on the old road beside a motorway (II/607 beside D7: 41 %
 * on it without, 98 % with). The detour it can cause is bounded by it; measured 1.17 at most.
 */
export const OFF_NUMBER = 1.3
/**
 * Changing from one kind of line to another in a combined leg costs as much as this many
 * metres. Without it a combined way changed its line 4 times in the median and two thirds
 * of them had a piece under 500 m: a patchwork nobody would draw.
 */
export const KIND_CHANGE_M = 1500

/** What a way carries along when it is on a road whose number it does not remember. */
const ROAD = 4
/** What a way carries along on each kind of line. A road adds the place of its numbers in `Network.numberSets`. */
const CARRIED: Record<Layer, number> = { water: 1, lane: 1, rail: 2, power: 3, road: ROAD }

/**
 * What a way costs. A metre of an edge costs `factor`, never below 1. Besides its place, a way
 * carries one number along: the kind of line it is on, and on a road the numbers of that road.
 * `changeM` is what it pays for taking an edge with what it carries, `after` what it carries then.
 * 0 is carried before the first edge.
 */
export interface Rules {
  /** How many different values can be carried. */
  readonly carriedValues: number
  /** The most a change can cost. */
  readonly maxChangeM: number
  factor: (edge: Edge) => number
  changeM: (carried: number, edge: Edge) => number
  after: (carried: number, edge: Edge) => number
}

/**
 * The rules for a way along `along` in `network`. `common` are the road numbers both ends of
 * the leg lie on, empty when there is none.
 */
export function rulesOf(network: Network, along: Layer | 'mix', common: ReadonlySet<string>): Rules {
  const { numberSets } = network
  // An edge is asked about many times, a class is one of a handful.
  const kinds: LineKind[] = []
  const kindOf = (edge: Edge) => (kinds[edge.kind] ??= lineKind(along, edge.kind))
  const onCommon = numberSets.map((set) => set.some((number) => common.has(number)))
  /** The numbers an edge makes a way remember, 0 when none: see SHORT_PIECE_M. */
  const numbersOf = (edge: Edge, kind: LineKind) => (kind.kind === SLIP_ROAD || edge.lengthM < SHORT_PIECE_M ? 0 : edge.numbers)
  // Whether two sets are different roads: they share no number. I/7 that is also E48 stays one road.
  const differs = new Map<number, boolean>()
  const differ = (a: number, b: number) => {
    if (a === b) return false
    const key = a * numberSets.length + b
    let value = differs.get(key)
    if (value === undefined) {
      value = !numberSets[a].some((number) => numberSets[b].includes(number))
      differs.set(key, value)
    }
    return value
  }
  return {
    carriedValues: ROAD + numberSets.length,
    maxChangeM: along === 'mix' ? KIND_CHANGE_M : along === 'road' ? NUMBER_CHANGE_M : 0,
    factor: (edge) => {
      const kind = kindOf(edge)
      return kind.layer === 'road' && common.size && !onCommon[edge.numbers] ? kind.factor * OFF_NUMBER : kind.factor
    },
    changeM: (carried, edge) => {
      const kind = kindOf(edge), now = CARRIED[kind.layer]
      if (!carried) return 0
      if (now !== ROAD) return carried === now ? 0 : KIND_CHANGE_M
      if (carried < ROAD) return KIND_CHANGE_M
      const numbers = numbersOf(edge, kind)
      return numbers && carried > ROAD && differ(carried - ROAD, numbers) ? NUMBER_CHANGE_M : 0
    },
    after: (carried, edge) => {
      const kind = kindOf(edge), now = CARRIED[kind.layer]
      if (now !== ROAD) return now
      const numbers = numbersOf(edge, kind)
      if (numbers) return ROAD + numbers
      // A short piece and a slip road are passed with the number of the road before them.
      return carried >= ROAD ? carried : ROAD
    },
  }
}
