import type { GeoJSON } from 'geojson'
import { xmlToGeoJSON } from '../../src/parsers/xmlToGeoJSON'

/** The content of a KML or GPX text, read like in `map-corridors/src/parsers/detect.ts`. */
export const parseTextToGeoJSON = (text: string, fileName: string): GeoJSON =>
  xmlToGeoJSON(new DOMParser().parseFromString(text, 'application/xml'), fileName)
