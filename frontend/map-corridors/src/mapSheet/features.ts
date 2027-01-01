import type { Feature, FeatureCollection } from 'geojson'
import { marginM, outline } from './geometry'
import type { MapSheet } from './types'

/** The whole map a sheet can lie on; the poles are beyond every base map. */
const WORLD = [[-180, -85], [180, -85], [180, 85], [-180, 85], [-180, -85]]

/**
 * What the map draws of a sheet; `kind` says which layer draws what: `outside` is everything
 * but the sheet, to be dimmed, `edge` the edge of the printed map and `band` the line the
 * points of the course should stay behind.
 */
export function sheetFeatures(sheet: MapSheet | null): FeatureCollection {
  if (!sheet) return { type: 'FeatureCollection', features: [] }
  const ring = (insetM: number): number[][] => outline(sheet, insetM).map(([lng, lat]) => [lng, lat])
  const edge = ring(0), band = sheet.marginNm > 0 ? ring(marginM(sheet)) : []
  const line = (kind: string, ring: number[][]): Feature => ({ type: 'Feature', properties: { kind }, geometry: { type: 'LineString', coordinates: ring } })
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', properties: { kind: 'outside' }, geometry: { type: 'Polygon', coordinates: [WORLD, edge] } },
      line('edge', edge),
      ...(band.length ? [line('band', band)] : []),
    ],
  }
}
