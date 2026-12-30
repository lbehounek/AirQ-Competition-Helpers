import { downloadBlob } from '@airq/shared-platform'

/** Offer a KML text to the browser as a file download. */
export function downloadKML(kmlContent: string, filename: string = 'corridors.kml') {
  downloadBlob(new Blob([kmlContent], { type: 'application/vnd.google-earth.kml+xml' }), filename)
}
