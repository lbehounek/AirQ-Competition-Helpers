import { lastChangeMs, type CompetitionsIndex } from '@airq/competitions'

/**
 * The list just read, with what the last look into the folders found out. The list
 * itself knows neither the photos nor the work on the map, and the next look takes a
 * while: without this every row lost its number and the rows jumped to another order
 * and back after each delete or rename (2026-12-29).
 */
export function keepFacts(next: CompetitionsIndex, previous: CompetitionsIndex | null): CompetitionsIndex {
  const known = new Map(previous?.competitions.map((c) => [c.id, c]))
  return {
    ...next,
    competitions: next.competitions.map((c) => {
      const old = known.get(c.id)
      if (old?.photosRead === undefined) return c
      const { photoCount, photosRead } = old
      // The list may be the newer one: the competition was just renamed, for example.
      const lastModified = (lastChangeMs(old) ?? 0) > (lastChangeMs(c) ?? 0) ? old.lastModified : c.lastModified
      return { ...c, photoCount, photosRead, lastModified }
    }),
  }
}
