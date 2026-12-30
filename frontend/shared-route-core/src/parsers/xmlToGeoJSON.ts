import { kml as kmlToGeoJSON, gpx as gpxToGeoJSON } from '@tmcw/togeojson'
import type { GeoJSON } from 'geojson'

/**
 * The content of a parsed KML or GPX file as GeoJSON. Throws for a document the XML
 * parser marked as damaged, and when neither format can read it.
 * The caller parses the text, because the parser of XML belongs to the browser. This
 * module has its own entry (`@airq/shared-route-core/parsers`), so that an app can load
 * the conversion only when a file is dropped.
 */
export function xmlToGeoJSON(xml: Document, fileNameHint?: string): GeoJSON {
  // Detect XML parse errors
  const parseError = xml.getElementsByTagName('parsererror')[0] || (xml as any).querySelector?.('parsererror')
  if (parseError) {
    const msg = parseError.textContent || 'Invalid XML'
    throw new Error(`XML parse error: ${msg}`)
  }

  const name = (fileNameHint || '').toLowerCase()
  const rootTag = xml.documentElement?.nodeName?.toLowerCase?.() || ''
  const tryParseKml = () => kmlToGeoJSON(xml) as unknown as GeoJSON
  const tryParseGpx = () => gpxToGeoJSON(xml) as unknown as GeoJSON

  // Prefer content-based detection
  if (rootTag.includes('kml')) {
    return tryParseKml()
  }
  if (rootTag.includes('gpx')) {
    return tryParseGpx()
  }

  // Fall back to extension
  if (name.endsWith('.kml')) {
    return tryParseKml()
  }
  if (name.endsWith('.gpx')) {
    return tryParseGpx()
  }

  // As a last resort, attempt both and aggregate errors
  let kmlErr: unknown = null
  try { return tryParseKml() } catch (e) { kmlErr = e }
  try { return tryParseGpx() } catch (gpxErr) {
    const kmlMsg = (kmlErr as any)?.message || String(kmlErr)
    const gpxMsg = (gpxErr as any)?.message || String(gpxErr)
    throw new Error(`Could not parse as KML or GPX. KML error: ${kmlMsg}. GPX error: ${gpxMsg}`)
  }
}
