// File-type routing for the dropzone. KML/GPX → existing corridor
// parser, JPEG/PNG → photo import pipeline (Phase 3 of photo-map-culling,
// ADR-021 — implicit routing, no mode toggle). Everything that is not a route
// goes to the photo import, which recognises a photo without a proper name or type
// by its content and names the files it refuses in its one message.
const SUPPORTED_KML_EXT_RX = /\.(kml|gpx)$/i

/** Split files into routes and everything else, each in the given order. */
export function classifyFiles(files: readonly File[]): { kml: File[]; image: File[] } {
  return {
    kml: files.filter((f) => SUPPORTED_KML_EXT_RX.test(f.name)),
    image: files.filter((f) => !SUPPORTED_KML_EXT_RX.test(f.name)),
  }
}
