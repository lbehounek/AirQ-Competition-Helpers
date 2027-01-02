import { createContext, useContext } from 'react'

/** Where a photo or a sign lies on the course, as its window says it. */
export interface PlaceFacts {
  /** From the point before, straight, in the unit of the discipline; null outside every leg. */
  readonly distance: number | null
  /** The stored name of that point. */
  readonly from: string | null
  /** Metres from the axis of the leg. */
  readonly besideM: number | null
}

/**
 * The facts of every photo and sign by its id; null in a discipline whose windows do not show
 * them (rally and precision keep the windows they have).
 *
 * A context, because the windows live inside the memoized map: as props, these numbers would
 * draw the whole map again each time one photo is moved.
 */
export const PlaceFactsContext = createContext<((id: string) => PlaceFacts) | null>(null)

/** The facts of one photo or sign, or null where the window does not show them. */
export const usePlaceFacts = (id: string): PlaceFacts | null => useContext(PlaceFactsContext)?.(id) ?? null
