import type { Feature, FeatureCollection, GeoJSON, LineString, Point } from 'geojson'
import { APP_FOLDER, APP_ROLE, findAppWritten } from '../kmlExport/appFeatures'
import { childElement, coordinatesElement, kmlElement, parseKml, serializeKml } from '../kmlExport/kmlDom'
import { KML_GROUND_MARKER_ICON_SCALE, KML_PHOTO_MARKER_ICON_SCALE } from './markerSizes'

/** Add a shared style, unless the file already has one with this id. */
function ensureStyle(doc: Document, id: string, innerXml: string) {
  if (Array.from(doc.getElementsByTagName('Style')).some(s => s.getAttribute('id') === id)) return
  // Parsed as a fragment of the file's own namespace; see kmlElement.
  const container = kmlElement(doc, 'Style')
  container.setAttribute('id', id)
  container.innerHTML = innerXml
  documentOf(doc).append(container)
}

/**
 * The `<Document>` of the file. A KML may do without one (a single Folder or
 * Placemark); everything then moves into a new one, because the name and the
 * shared styles need it. A Document nested in a folder does not count: it is a
 * part of the course with a name of its own.
 */
function documentOf(doc: Document): Element {
  const root = doc.documentElement
  const existing = childElement(root, 'Document')
  if (existing) return existing
  const created = kmlElement(doc, 'Document', Array.from(root.children))
  root.append(created)
  return created
}

/**
 * Name the document. Only its own `<name>` may be touched: the first one found
 * anywhere belonged to a placemark in every course we have, which renamed the
 * start point, and the exported file then had no SP and no corridors (LMC-03).
 */
function setDocumentName(doc: Document, name: string) {
  const documentEl = documentOf(doc)
  const own = childElement(documentEl, 'name')
  const renamed = kmlElement(doc, 'name', name)
  if (own) own.replaceWith(renamed)
  else documentEl.prepend(renamed)
}

/** A folder of the export directly in the document, created when missing. */
function ensureFolder(doc: Document, folderName: string): Element {
  const documentEl = documentOf(doc)
  const existing = Array.from(documentEl.children)
    .find(c => c.localName === 'Folder' && childElement(c, 'name')?.textContent === folderName)
  if (existing) return existing
  const folder = kmlElement(doc, 'Folder', [kmlElement(doc, 'name', folderName)])
  documentEl.append(folder)
  return folder
}

/** Value of the `role` field of a placemark. */
function roleOf(placemark: Element): string | undefined {
  const extended = childElement(placemark, 'ExtendedData')
  const field = extended && Array.from(extended.getElementsByTagName('*')).find(e => e.getAttribute('name') === 'role')
  return (field && (childElement(field, 'value') ?? field).textContent) ?? undefined
}

/** The placemarks an earlier export added to this file. */
export function appPlacemarks(doc: Document): { element: Element; role: string }[] {
  const all = Array.from(doc.getElementsByTagName('Placemark')).map(element => ({
    element,
    name: childElement(element, 'name')?.textContent,
    role: roleOf(element)?.trim() ?? '',
    geometryType: ['Point', 'LineString'].find(tag => childElement(element, tag)),
  }))
  // The same rule as for the import: what the next import needs has to stay here.
  const ours = findAppWritten(all)
  return all.filter((_p, i) => ours[i])
}

/**
 * Take out what an earlier export wrote. The map does not show those pins, so
 * they would stay next to the current ones: the same photo twice, once with an
 * old letter or place. Folders are removed only when they are ours and empty.
 */
function removeAppPlacemarks(doc: Document) {
  const ours: string[] = Object.values(APP_FOLDER)
  for (const { element } of appPlacemarks(doc)) {
    const parent = element.parentElement
    element.remove()
    if (
      parent?.localName === 'Folder'
      && ours.includes(childElement(parent, 'name')?.textContent ?? '')
      && Array.from(parent.children).every(c => c.localName === 'name')
    ) parent.remove()
  }
}

/** Fields that let the next import recognise what we wrote; see kmlExport/appFeatures.ts. */
const extendedData = (doc: Document, fields: Record<string, string | undefined>): Element[] => {
  const data = Object.entries(fields).filter((f): f is [string, string] => !!f[1]).map(([name, value]) => {
    const el = kmlElement(doc, 'Data', [kmlElement(doc, 'value', value)])
    el.setAttribute('name', name)
    return el
  })
  return data.length > 0 ? [kmlElement(doc, 'ExtendedData', data)] : []
}

/** A placemark with its children in the order the KML schema asks for. */
const placemark = (doc: Document, name: string, styleId: string, fields: Record<string, string | undefined>, geometry: Element): Element =>
  kmlElement(doc, 'Placemark', [
    kmlElement(doc, 'name', name),
    kmlElement(doc, 'styleUrl', `#${styleId}`),
    ...extendedData(doc, fields),
    geometry,
  ])

/** Add a corridor border or a gate. */
function addLinePlacemark(doc: Document, name: string, coords: number[][], styleId: string, role: string) {
  const line = kmlElement(doc, 'LineString', [kmlElement(doc, 'tessellate', '1'), coordinatesElement(doc, coords)])
  ensureFolder(doc, APP_FOLDER.corridors).append(placemark(doc, name, styleId, { role }, line))
}

/** Add a photo or a ground marker. */
function addPointPlacemark(doc: Document, name: string, coord: number[], role?: string, styleId = 'labelPoint', markerType?: string) {
  const parentEl = role === APP_ROLE.photo ? ensureFolder(doc, APP_FOLDER.photos) : documentOf(doc)
  const point = kmlElement(doc, 'Point', [coordinatesElement(doc, [coord])])
  // markerType: the raw enum, so that other tools get the shape without the image.
  parentEl.append(placemark(doc, name, styleId, { role, markerType }, point))
}

/** Escape a value for the style snippets, which are parsed as XML. */
function escapeXmlAttr(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

/** Style with the symbol of one ground marker type; returns its id. */
function ensureGroundMarkerStyle(doc: Document, type: string, iconHref: string) {
  const id = `groundMarker_${type}`
  // LabelStyle scale=0 hides the visible `<name>` text (feedback 2026-04-18:
  // labels cluttered the map; users want the icon only).
  // hotSpot anchors the *bottom-centre* of the composite pin icon (the
  // pin tip) on the marker's lat/lng — feedback 2026-04-25: the symbol now
  // sits in a square at the top with a pin underneath, so the point of
  // contact is the bottom of the canvas, not the centre.
  // The base icon scale was originally 0.6 to match the yellow photo
  // pushpins at typical map zooms (feedback 2026-04-25). It now lives in
  // `markerSizes.ts` and was bumped +50% (feedback 2026-05-10) so markers
  // read clearly at the zoom levels users actually browse to.
  ensureStyle(
    doc,
    id,
    `<IconStyle><scale>${KML_GROUND_MARKER_ICON_SCALE}</scale><Icon><href>${escapeXmlAttr(iconHref)}</href></Icon><hotSpot x="0.5" y="0" xunits="fraction" yunits="fraction"/></IconStyle><LabelStyle><scale>0</scale></LabelStyle>`,
  )
  return id
}

/** A property as a text; anything else, and an empty one, counts as missing. */
const textOrUndefined = (value: unknown): string | undefined =>
  typeof value === 'string' && value !== '' ? value : undefined

export type AppendOptions = {
  /**
   * Optional map of ground marker type → PNG data URI. When provided, each
   * ground marker placemark gets its own IconStyle pointing at the raster of
   * the shape users see in the app (see `rasterizeGroundMarkerSet`). Missing
   * entries fall back to the default yellow-dot style.
   */
  groundMarkerIcons?: Record<string, string>
}

/**
 * Add photos, ground markers and corridors to a KML and name it. Everything the
 * author of the file wrote stays: placemarks, folders, styles, extended data and
 * other namespaces. Only what an earlier export of ours added is replaced.
 * Throws when the text is no KML; `createKmlExport` checks that first.
 */
export function appendFeaturesToKML(originalKml: string, extra: GeoJSON, docName?: string, options?: AppendOptions): string {
  const xml = parseKml(originalKml)
  if (!xml) throw new Error('Not a KML document')
  removeAppPlacemarks(xml)
  if (docName) setDocumentName(xml, docName)

  // Ensure styles for appended content
  ensureStyle(xml, 'greenLine', '<LineStyle><color>ff00ff00</color><width>2</width></LineStyle>')
  ensureStyle(xml, 'labelPoint', '<IconStyle><color>ff00ffff</color><scale>0.8</scale></IconStyle><LabelStyle><scale>1</scale></LabelStyle>')
  // Dedicated style for photo markers — explicit yellow-pushpin href so every
  // KML viewer (Google Earth, Maps, mobile) shows the same pin the app and
  // PNG export render. The default `labelPoint` style drops to a grey
  // placeholder in some viewers because it lacks an `<Icon>` (feedback
  // 2026-04-23: yellow pin missing from KML, but present in PNG).
  ensureStyle(
    xml,
    'photoMarker',
    `<IconStyle><color>ff00ffff</color><scale>${KML_PHOTO_MARKER_ICON_SCALE}</scale><Icon><href>https://maps.google.com/mapfiles/kml/pushpin/ylw-pushpin.png</href></Icon><hotSpot x="20" y="2" xunits="pixels" yunits="pixels"/></IconStyle><LabelStyle><scale>0.9</scale></LabelStyle>`,
  )

  // Register one IconStyle per used ground-marker type (feedback 2026-04-18:
  // KML should show the same shapes as screen + print, not just generic pins).
  const iconMap = options?.groundMarkerIcons || {}
  const groundMarkerStyleIds = new Map<string, string>()
  for (const [type, href] of Object.entries(iconMap)) {
    if (!type || !href) continue
    groundMarkerStyleIds.set(type, ensureGroundMarkerStyle(xml, type, href))
  }

  const features = extra.type === 'FeatureCollection' ? (extra as FeatureCollection).features : [extra as Feature]

  for (const feature of features) {
    if (!feature.geometry) continue
    const { name: rawName, role: rawRole, segment, markerType: rawType } = feature.properties ?? {}
    const role = textOrUndefined(rawRole)
    if (feature.geometry.type === 'LineString') {
      const ls = feature.geometry as LineString
      // Always with a role: a line without one would be read as a part of the route.
      const lineRole = role ?? APP_ROLE.corridor
      addLinePlacemark(xml, textOrUndefined(segment) ?? lineRole, ls.coordinates, 'greenLine', lineRole)
    } else if (feature.geometry.type === 'Point') {
      const pt = feature.geometry as Point
      // Treat an explicit empty `name` as intentional (feedback 2026-04-18:
      // hide ground-marker label text in Google Earth) rather than falling
      // through to the role/'point' fallback.
      const name = typeof rawName === 'string' ? rawName : (role ?? 'point')
      const markerType = textOrUndefined(rawType)
      const customStyleId = role === APP_ROLE.groundMarker && markerType
        ? groundMarkerStyleIds.get(markerType)
        : role === APP_ROLE.photo
          ? 'photoMarker'
          : undefined
      addPointPlacemark(xml, name, pt.coordinates, role, customStyleId, markerType)
    }
  }

  return serializeKml(xml)
}
