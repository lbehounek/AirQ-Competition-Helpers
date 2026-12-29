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
      if (!old) return c
      // The list may be the newer one: the competition was just renamed, for example.
      const lastModified = (lastChangeMs(old) ?? 0) > (lastChangeMs(c) ?? 0) ? old.lastModified : c.lastModified
      // Without a look the old number says nothing, see `forgetPhotos`.
      const photos = old.photosRead === undefined ? {} : { photoCount: old.photoCount, photosRead: old.photosRead }
      return { ...c, ...photos, lastModified }
    }),
  }
}

/**
 * The list with the photos not counted yet, for a page shown again after a visit to the
 * map or the editor. Photos were probably added there, and the old number next to the
 * Delete button would pass for a fresh one (2026-12-29). The dates stay, for the order.
 */
export function forgetPhotos(index: CompetitionsIndex): CompetitionsIndex {
  return { ...index, competitions: index.competitions.map((c) => ({ ...c, photosRead: undefined })) }
}
