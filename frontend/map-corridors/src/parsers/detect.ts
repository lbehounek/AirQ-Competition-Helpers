import { xmlToGeoJSON } from '@airq/shared-route-core/parsers'
import type { GeoJSON } from 'geojson'

export async function parseFileToGeoJSON(file: File): Promise<GeoJSON> {
  const text = await file.text()
  return parseTextToGeoJSON(text, file.name)
}

/** The content of a KML or GPX text as GeoJSON; throws when it cannot be read. */
export function parseTextToGeoJSON(text: string, fileNameHint?: string): GeoJSON {
  return xmlToGeoJSON(new DOMParser().parseFromString(text, 'application/xml'), fileNameHint)
}
