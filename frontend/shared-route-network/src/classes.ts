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
 * From the air a road between villages is easier to follow than a street, and a motorway
 * is no landmark for one leg but a border; a slip road is only a way from one to another.
 */
export const COST: Record<Layer | 'mix', readonly number[]> = {
  road: [1.6, 1.2, 1, 1, 1, 1.15, 1.5, 1.8],
  lane: [1],
  rail: [1, 1],
  water: [1, 1, 1.6],
  power: [1],
  // The parts of combine.ts. Roads are everywhere, so without this a combined leg is a road.
  mix: [1, 1.1, 1.15, 1.7, 2.3],
}
