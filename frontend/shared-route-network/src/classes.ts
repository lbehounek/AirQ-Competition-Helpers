/**
 * What a leg can follow. The same names as the directories of the tiles. `lane` is a field
 * or forest road, `highway=track` of OpenStreetMap: the check of the web bundle refuses
 * every path with the word "track", because that is what recordings of flights are called.
 */
export const LAYERS = ['road', 'lane', 'rail', 'water', 'power'] as const
export type Layer = (typeof LAYERS)[number]

/**
 * How much dearer a metre of each class is, by the class number written by
 * scripts/route-network/build_network.py. Never below 1: the search relies on the straight
 * line being the cheapest possible way.
 *
 * road   motorway, expressway, I., II., III. class, local road, street, slip road. The main
 *        road is the line a person draws: until 2027-01-01 a motorway cost 1.6 as "a border,
 *        not a landmark", and a leg between two points on D7 wove along the lanes beside it
 *        (5 of 30 such legs in the country stayed on their motorway). Measured on 461 legs:
 *        the big roads equal, the small ones a little dearer; a stronger order starts the
 *        opposite fault, a leg along a III. class road that leaves it for a bigger one.
 * rail   track, narrow gauge, link between two tracks of one line
 * water  river, canal, stream
 * power  220 kV and more, 110 kV, voltage not known, link across a substation
 */
export const COST: Record<Layer, readonly number[]> = {
  road: [1, 1, 1, 1.05, 1.15, 1.3, 1.6, 1.2],
  lane: [1],
  rail: [1, 1, 1.2],
  water: [1, 1, 1.6],
  power: [1, 1, 1.3, 2],
}
/** A class the data may get later costs this much, rather than nothing. */
const UNKNOWN_COST = 2

/** The class of a slip road: only a way from one road to another, so its number means nothing. */
export const SLIP_ROAD = 7

/**
 * What a combined leg is made of, and how many times dearer each is inside it. Roads are
 * everywhere, so without this a combined leg is a road. Streams are left out: too small to
 * change to in flight. Lanes too: they connect only through roads.
 */
export const MIX_PARTS: ReadonlyArray<{ layer: Layer; kinds: readonly number[]; times: number }> = [
  { layer: 'water', kinds: [0, 1], times: 1 },
  { layer: 'rail', kinds: [0, 1, 2], times: 1.1 },
  { layer: 'power', kinds: [0, 1, 2, 3], times: 1.15 },
  { layer: 'road', kinds: [0, 1, 2, 3, 4, 5, 6, 7], times: 1.7 },
]
/** Room for the classes of one layer in the class number of a combined network. */
const MIX_CLASSES = 16

/** The class number an edge has in a combined network: which part it is of, and its own class. */
export const mixKind = (part: number, kind: number): number => part * MIX_CLASSES + kind

/** What an edge is, whatever network it is in: its layer, its class there, and the price of a metre of it. */
export interface LineKind { readonly layer: Layer; readonly kind: number; readonly factor: number }

/** What an edge of class `kind` is in a network of `along`. */
export function lineKind(along: Layer | 'mix', kind: number): LineKind {
  if (along !== 'mix') return { layer: along, kind, factor: COST[along][kind] ?? UNKNOWN_COST }
  const { layer, times } = MIX_PARTS[Math.floor(kind / MIX_CLASSES)], own = kind % MIX_CLASSES
  return { layer, kind: own, factor: (COST[layer][own] ?? UNKNOWN_COST) * times }
}
