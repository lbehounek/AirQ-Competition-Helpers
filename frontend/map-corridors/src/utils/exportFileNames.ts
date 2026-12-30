import { slugifyForFilename } from '@airq/shared-storage'

// Exported files carry a slug of the competition name, so that a folder of exports
// stays sortable and self-identifying. Without a known name (no competitionId in the
// URL, or not in the list) they keep the names from before.

/** `corridors-plzen-2026.kml` */
export function kmlFileName(competitionName: string | null): string {
  const slug = competitionName ? slugifyForFilename(competitionName) : ''
  return slug ? `corridors-${slug}.kml` : 'corridors_export.kml'
}

/** `map-print-plzen-2026-2026-05-17.png`; the day is that of UTC. */
export function mapPrintFileName(competitionName: string | null, now: Date): string {
  const slug = competitionName ? slugifyForFilename(competitionName) : ''
  const day = now.toISOString().slice(0, 10)
  return slug ? `map-print-${slug}-${day}.png` : `map-print-${day}.png`
}
