// The base of the export when there is no original KML: a GPX, a file whose
// original can no longer be read, or a map with markers only (LMC-13).

import type { Feature, GeoJSON, Geometry, Position } from 'geojson'
import { coordinatesElement, KML_NS, kmlElement, serializeKml } from './kmlDom'

/** The red of the route on the map (#d32f2f) in KML order: alpha, blue, green, red. */
const ROUTE_COLOR = 'ff2f2fd3'

/** The features of any GeoJSON, a bare geometry included. */
function featuresOf(geojson: GeoJSON): Feature[] {
  if (geojson.type === 'FeatureCollection') return geojson.features
  if (geojson.type === 'Feature') return [geojson]
  return [{ type: 'Feature', properties: {}, geometry: geojson }]
}

/**
 * KML elements for a geometry. The order and every vertex stay as they are,
 * because dashed legs and gates are recognised by them when the file is read.
 */
function geometryElements(doc: Document, g: Geometry | null): Element[] {
  const line = (tag: 'LineString' | 'LinearRing', coords: Position[]) =>
    // Tessellate: without it a long leg is a straight chord that hides under the terrain.
    kmlElement(doc, tag, [kmlElement(doc, 'tessellate', '1'), coordinatesElement(doc, coords)])
  const polygon = (rings: Position[][]) => kmlElement(doc, 'Polygon', rings.map((ring, i) =>
    kmlElement(doc, i === 0 ? 'outerBoundaryIs' : 'innerBoundaryIs', [line('LinearRing', ring)])))
  const point = (c: Position) => kmlElement(doc, 'Point', [coordinatesElement(doc, [c])])
  switch (g?.type) {
    case 'Point': return [point(g.coordinates)]
    case 'MultiPoint': return g.coordinates.map(point)
    case 'LineString': return [line('LineString', g.coordinates)]
    case 'MultiLineString': return g.coordinates.map(c => line('LineString', c))
    case 'Polygon': return [polygon(g.coordinates)]
    case 'MultiPolygon': return g.coordinates.map(polygon)
    case 'GeometryCollection': return g.geometries.flatMap(x => geometryElements(doc, x))
    default: return []
  }
}

/** The first of these properties that holds a text. */
const textOf = (f: Feature, keys: readonly string[]): string | undefined =>
  keys.map(k => f.properties?.[k]).find((v): v is string => typeof v === 'string' && v.trim() !== '')

/** One route feature as a placemark, null when it has no geometry. */
function placemark(doc: Document, f: Feature): Element | null {
  const geometry = geometryElements(doc, f.geometry)
  if (geometry.length === 0) return null
  // The same properties, in the same order, that findNamedPoints reads.
  const name = textOf(f, ['name', 'Name', 'title'])
  const description = textOf(f, ['description', 'desc', 'cmt'])
  return kmlElement(doc, 'Placemark', [
    ...(name === undefined ? [] : [kmlElement(doc, 'name', name)]),
    ...(description === undefined ? [] : [kmlElement(doc, 'description', description)]),
    kmlElement(doc, 'styleUrl', f.geometry?.type === 'Point' ? '#labelPoint' : '#routeLine'),
    // A track with pauses has several lines; they stay one placemark as in the source.
    ...(geometry.length === 1 ? geometry : [kmlElement(doc, 'MultiGeometry', geometry)]),
  ])
}

/**
 * A KML with the parsed route: lines, turning points and their names. `null`
 * gives an empty document, the base for a map that has only markers.
 */
export function routeToKml(route: GeoJSON | null): string {
  const doc = document.implementation.createDocument(KML_NS, 'kml')
  const style = kmlElement(doc, 'Style', [
    kmlElement(doc, 'LineStyle', [kmlElement(doc, 'color', ROUTE_COLOR), kmlElement(doc, 'width', '3')]),
  ])
  style.setAttribute('id', 'routeLine')
  const placemarks = (route ? featuresOf(route) : []).map(f => placemark(doc, f)).filter(p => p !== null)
  doc.documentElement.append(kmlElement(doc, 'Document', [style, ...placemarks]))
  return serializeKml(doc)
}
