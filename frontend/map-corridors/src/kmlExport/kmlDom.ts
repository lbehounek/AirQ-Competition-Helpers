// Small helpers for building KML elements. Everything goes through the DOM, so
// names with &, <, quotes or Czech letters are escaped by the serializer.

export const KML_NS = 'http://www.opengis.net/kml/2.2'

/**
 * Text that XML 1.0 can carry. A control character (they come along with text
 * pasted from Word) or half of a surrogate pair would be written as it is and
 * make the whole file unreadable.
 */
export const xmlText = (text: string): string =>
  // With the `u` flag the last range matches only surrogates that have no partner.
  // eslint-disable-next-line no-control-regex
  text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF\uD800-\uDFFF]/gu, '')

/**
 * Create an element in the namespace of the file. Older files use the namespace
 * of KML 2.1 or none, and mixing two in one file makes readers skip the rest.
 */
export function kmlElement(doc: Document, tag: string, content: string | readonly Element[] = []): Element {
  const el = doc.createElementNS(doc.documentElement.namespaceURI, tag)
  if (typeof content === 'string') el.textContent = xmlText(content)
  else el.append(...content)
  return el
}

/** The first DIRECT child with this tag. `getElementsByTagName` also finds the ones of nested placemarks. */
export const childElement = (parent: Element, tag: string): Element | undefined =>
  Array.from(parent.children).find(c => c.localName === tag && c.namespaceURI === parent.namespaceURI)

/** `lng,lat[,alt]`; the altitude only when the source has one. */
const position = (c: readonly number[]): string => c.slice(0, 3).filter(Number.isFinite).join(',')

/** A `<coordinates>` element. Positions without a usable place are left out. */
export const coordinatesElement = (doc: Document, coords: readonly (readonly number[])[]): Element =>
  kmlElement(doc, 'coordinates', coords.filter(c => Number.isFinite(c[0]) && Number.isFinite(c[1])).map(position).join('\n'))

/** Fields that the next import reads: what is ours, and what a line of the course says about itself. Empty for none. */
export const extendedData = (doc: Document, fields: Record<string, string | undefined>): Element[] => {
  const data = Object.entries(fields).filter((f): f is [string, string] => !!f[1]).map(([name, value]) => {
    const el = kmlElement(doc, 'Data', [kmlElement(doc, 'value', value)])
    el.setAttribute('name', name)
    return el
  })
  return data.length > 0 ? [kmlElement(doc, 'ExtendedData', data)] : []
}

/** Parse a KML file; null when it is damaged or something else (a GPX, for example). */
export function parseKml(text: string): Document | null {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length > 0) return null
  return doc.documentElement?.localName.toLowerCase() === 'kml' ? doc : null
}

/**
 * The document as text for a UTF-8 file. The declaration is written anew: the
 * serializer may repeat the one of the source, and a source saved as
 * windows-1250 would then promise an encoding the exported file does not have.
 */
export const serializeKml = (doc: Document): string =>
  '<?xml version="1.0" encoding="UTF-8"?>\n'
  + new XMLSerializer().serializeToString(doc).replace(/^\s*<\?xml[^>]*\?>\s*/, '')
