import type { LegOption, LngLat } from '@airq/shared-route-network'

const escapeXml = (text: string) => text.replace(/[<>&'"]/g, (char) => `&#${char.charCodeAt(0)};`)
const numberOf = (name: string) => Number(/\d+/.exec(name)?.[0] ?? 0)

/** Turning points of a KML or GPX file in the order SP, TP1…, FP; empty when it has none. */
export function readPoints(text: string): LngLat[] {
  const xml = new DOMParser().parseFromString(text, 'application/xml')
  if (xml.querySelector('parsererror')) throw new Error('Soubor se nepodařilo přečíst.')
  const named: Array<{ name: string; at: LngLat }> = []
  for (const mark of xml.getElementsByTagNameNS('*', 'Placemark')) {
    const at = mark.getElementsByTagNameNS('*', 'Point')[0]?.getElementsByTagNameNS('*', 'coordinates')[0]?.textContent?.trim().split(',').map(Number)
    if (at) named.push({ name: mark.getElementsByTagNameNS('*', 'name')[0]?.textContent?.trim() ?? '', at: [at[0], at[1]] })
  }
  for (const mark of xml.getElementsByTagNameNS('*', 'wpt')) {
    named.push({ name: mark.getElementsByTagNameNS('*', 'name')[0]?.textContent?.trim() ?? '', at: [Number(mark.getAttribute('lon')), Number(mark.getAttribute('lat'))] })
  }
  const rank = (name: string) => (/^SP\b/i.test(name) ? 0 : /^FP\b/i.test(name) ? 10_000 : numberOf(name))
  const seen = new Set<number>()
  return named.filter(({ name, at }) => /^(SP|FP|(TP|CP)[\s_-]*\d+)\b/i.test(name) && at.every(Number.isFinite))
    .sort((a, b) => rank(a.name) - rank(b.name))
    .filter(({ name }) => !seen.has(rank(name)) && seen.add(rank(name)))
    .map(({ at }) => at)
}

/** The course as KML: one line per leg and the turning points, as Photo Placement reads it. */
export function writeKml(points: readonly LngLat[], legs: readonly LegOption[], nameOf: (index: number) => string): string {
  const coordinates = (line: readonly LngLat[]) => line.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)},0`).join(' ')
  const marks = [
    ...legs.map((leg, i) => `<Placemark><name>${escapeXml(`${nameOf(i)} - ${nameOf(i + 1)}`)}</name><LineString><tessellate>1</tessellate><coordinates>${coordinates(leg.points)}</coordinates></LineString></Placemark>`),
    ...points.map((point, i) => `<Placemark><name>${escapeXml(nameOf(i))}</name><Point><coordinates>${coordinates([point])}</coordinates></Point></Placemark>`),
  ]
  return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>AirQ</name><description>Map data © OpenStreetMap contributors, ODbL</description>\n${marks.join('\n')}\n</Document></kml>\n`
}
