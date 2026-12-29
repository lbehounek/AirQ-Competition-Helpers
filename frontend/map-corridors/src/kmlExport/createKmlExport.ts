// Puts the KML export together: the base (the original file or the parsed route)
// and what the map shows on top of it. Saving the text is up to the caller.

import type { Feature, GeoJSON } from 'geojson'
import type { GroundMarker, GroundMarkerType, PhotoMarker } from '../types/markers'
import { buildPhotoMarkerKmlName } from '../types/markers'
import { isMarkerVisibleOnMap } from '../map/photoLayers/markerVisibility'
import { rasterizeGroundMarkerSet } from '../utils/groundMarkerPng'
import { appendFeaturesToKML, appPlacemarks } from '../utils/kmlMerge'
import { APP_ROLE } from './appFeatures'
import { parseKml } from './kmlDom'
import { routeToKml } from './routeKml'

export type KmlExportInput = {
  /** Text of the original KML, null when the route has none (GPX, no route). */
  originalKml: string | null
  route: GeoJSON | null
  /** Corridor borders and gates as shown on the map. */
  corridorLines: readonly (GeoJSON | null | undefined)[]
  markers: readonly PhotoMarker[]
  groundMarkers: readonly GroundMarker[]
  /** Name of the document in Google Earth. */
  docName: string
}

export type KmlExportResult = {
  kml: string
  /** False when the file was built from the parsed route. */
  fromOriginal: boolean
  /** Ground markers that will show as plain points. */
  failedIcons: GroundMarkerType[]
}

/** Is there anything on the map to export? Rejected photos are not on it. */
export const canExportKml = (
  { route, markers, groundMarkers }: Pick<KmlExportInput, 'route' | 'markers' | 'groundMarkers'>,
): boolean => route !== null || groundMarkers.length > 0 || markers.some(isMarkerVisibleOnMap)

/** A point feature for the export. */
const pin = (lng: number, lat: number, properties: Record<string, unknown>): Feature =>
  ({ type: 'Feature', properties, geometry: { type: 'Point', coordinates: [lng, lat] } })

/** Photos and ground markers, exactly those the map shows. */
const pinFeatures = (markers: readonly PhotoMarker[], groundMarkers: readonly GroundMarker[]): Feature[] => [
  // Rejected photos are hidden on the live map; without this gate a rejected
  // variant came back as a stray pin at its original EXIF spot.
  ...markers.filter(isMarkerVisibleOnMap).map(m => pin(m.lng, m.lat, {
    // Custom name with the file name in brackets, after the answer-sheet letter.
    name: buildPhotoMarkerKmlName(m),
    role: APP_ROLE.photo,
  })),
  // No visible name: the labels cluttered Google Earth (feedback 2026-04-18).
  // The type stays in ExtendedData.
  ...groundMarkers.map(gm => pin(gm.lng, gm.lat, { name: '', role: APP_ROLE.groundMarker, markerType: gm.type })),
]

/** The features of the corridor collections in one list. */
const lineFeatures = (collections: KmlExportInput['corridorLines']): Feature[] =>
  collections.flatMap(c => (c?.type === 'FeatureCollection' ? c.features : []))

/**
 * Build the exported KML. There is always a result: when the original is missing
 * or unusable, the route the map draws takes its place.
 */
export async function createKmlExport(input: KmlExportInput): Promise<KmlExportResult> {
  const { originalKml, route, corridorLines, markers, groundMarkers, docName } = input
  // Google Earth shows the same symbols as the map and the print (feedback 2026-04-18).
  const types = Array.from(new Set(groundMarkers.map(gm => gm.type)))
  const { icons, failed } = types.length > 0
    ? await rasterizeGroundMarkerSet(types, 128)
    : { icons: {}, failed: [] }

  const parsed = originalKml === null ? null : parseKml(originalKml)
  const original = parsed && originalKml
  const features = [
    // A file made by someone else keeps its own look: since 2.1.0 the export adds
    // no corridors to it. A file we build is complete, and one we built earlier
    // stays so, with the corridors as they are now.
    ...(!parsed || appPlacemarks(parsed).some(p => p.role === APP_ROLE.corridor) ? lineFeatures(corridorLines) : []),
    ...pinFeatures(markers, groundMarkers),
  ]
  return {
    kml: appendFeaturesToKML(
      original ?? routeToKml(route),
      { type: 'FeatureCollection', features },
      docName,
      { groundMarkerIcons: icons },
    ),
    fromOriginal: original !== null,
    failedIcons: failed,
  }
}
