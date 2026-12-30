// The base of the export when there is no original KML: a GPX, a file whose
// original can no longer be read, or a map with markers only (LMC-13).

import type { Feature, GeoJSON, Geometry, Position } from 'geojson'
import { creditsOf } from '@airq/shared-route-core'
import { LEG_PROPERTY } from '@airq/shared-route-network'
import { coordinatesElement, extendedData, KML_NS, kmlElement, serializeKml } from './kmlDom'

/** The red of the route on the map (#d32f2f) in KML order: alpha, blue, green, red. */
const ROUTE_COLOR = 'ff2f2fd3'
/** A leg without a corridor. A KML has no dashed lines, so it is thinner and half transparent. */
const SCENIC_COLOR = 'a62f2fd3'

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

/** What a leg of a drawn course says about itself. Without it a new import would guess the legs again. */
const legFields = ({ properties }: Feature): Record<string, string | undefined> =>
  Object.fromEntries(Object.values(LEG_PROPERTY).map((name) => {
    const value: unknown = properties?.[name]
    return [name, value === undefined || value === null ? undefined : String(value)]
  }))

/** One route feature as a placemark, null when it has no geometry. */
function placemark(doc: Document, f: Feature): Element | null {
  const geometry = geometryElements(doc, f.geometry)
  if (geometry.length === 0) return null
  // The same properties, in the same order, that findNamedPoints reads.
  const name = textOf(f, ['name', 'Name', 'title'])
  const description = textOf(f, ['description', 'desc', 'cmt'])
  const fields = legFields(f)
  const lineStyle = fields[LEG_PROPERTY.scenic] === 'true' ? '#scenicLine' : '#routeLine'
  return kmlElement(doc, 'Placemark', [
    ...(name === undefined ? [] : [kmlElement(doc, 'name', name)]),
    ...(description === undefined ? [] : [kmlElement(doc, 'description', description)]),
    kmlElement(doc, 'styleUrl', f.geometry?.type === 'Point' ? '#labelPoint' : lineStyle),
    ...extendedData(doc, fields),
    // A track with pauses has several lines; they stay one placemark as in the source.
    ...(geometry.length === 1 ? geometry : [kmlElement(doc, 'MultiGeometry', geometry)]),
  ])
}

/**
 * A KML with the parsed route: lines, turning points and their names. `null`
 * gives an empty document, the base for a map that has only markers. Whom to credit for
 * the lines is in the description of the document, where every reader shows it.
 */
export function routeToKml(route: GeoJSON | null): string {
  const doc = document.implementation.createDocument(KML_NS, 'kml')
  const lineStyle = (id: string, color: string, width: string) => {
    const style = kmlElement(doc, 'Style', [
      kmlElement(doc, 'LineStyle', [kmlElement(doc, 'color', color), kmlElement(doc, 'width', width)]),
    ])
    style.setAttribute('id', id)
    return style
  }
  const credits = creditsOf(route)
  const placemarks = (route ? featuresOf(route) : []).map(f => placemark(doc, f)).filter(p => p !== null)
  doc.documentElement.append(kmlElement(doc, 'Document', [
    ...(credits.length ? [kmlElement(doc, 'description', credits.join(', '))] : []),
    lineStyle('routeLine', ROUTE_COLOR, '3'),
    ...(placemarks.some(p => p.getElementsByTagName('styleUrl')[0]?.textContent === '#scenicLine') ? [lineStyle('scenicLine', SCENIC_COLOR, '2')] : []),
    ...placemarks,
  ]))
  return serializeKml(doc)
}
