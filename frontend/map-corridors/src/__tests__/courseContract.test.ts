/**
 * A drawn course keeps everything on its way through the application (2026-12-30): from the
 * drawing to the computation, to an exported KML, and back by loading that file. Nothing in
 * between may guess the legs from the shape of the lines.
 */
import { describe, expect, it } from 'vitest'
import type { FeatureCollection, LineString } from 'geojson'
import { drawingFromCourse, drawingToGeojson, EMPTY_DRAWING, LEG_PROPERTY, OSM_CREDIT, type LngLat, type SettledDrawing } from '@airq/shared-route-network'
import { buildCourseMatcher, corridorConfig, creditsOf, type ComputedRoute } from '@airq/shared-route-core'
import { createKmlExport } from '../kmlExport/createKmlExport'
import { creditHtml } from '../map/creditHtml'
import { courseOverlays } from '../map/courseOverlays'
import { lineLayers } from '../map/lineLayers'
import { prepareCourse, prepareRoute } from '../routeImport/prepareRoute'

const RULES = corridorConfig('rally', true)
const PLACES: LngLat[] = [[15, 50], [15.1, 50.02], [15.105, 50.0215], [15.2, 50.1], [15.35, 50.1]]
/**
 * Everything the guess gets wrong: a leg of 400 m, one with three vertices of under 3 km, and
 * two that come back along the same road.
 */
const DRAWING: SettledDrawing = {
  ...EMPTY_DRAWING,
  points: PLACES.map((at, i) => ({ id: `p${i}`, at })),
  legs: [
    { along: 'water', state: 'done', scenic: true, line: [PLACES[0], [15.03, 50.03], [15.06, 49.99], PLACES[1]] },
    { along: 'straight', state: 'done', scenic: false, line: [PLACES[1], PLACES[2]] },
    { along: 'road', state: 'done', scenic: false, line: [PLACES[2], [15.15, 50.09], PLACES[3]] },
    { along: 'own', state: 'done', scenic: false, line: [PLACES[3], PLACES[4]], source: 'Somebody & Co. <maps>' },
  ],
}
const computed = () => {
  const made = prepareCourse(drawingToGeojson(DRAWING, null).geojson, RULES, { isDrawn: true })
  if (!made.ok) throw made.error
  return made
}
const exported = async (route: ComputedRoute) => (await createKmlExport({
  originalKml: null, route: route.geojson, corridorLines: [route.leftSegments, route.rightSegments, route.gates],
  markers: [], groundMarkers: [], docName: 'Žďár & spol.',
})).kml
const waypoints = (route: ComputedRoute) => buildCourseMatcher(route, RULES).waypoints

describe('a drawn course', () => {
  it('comes back from its KML the same: points, tracks, scenic legs, corridors and credits', async () => {
    const { route, warnings } = computed()
    const back = await prepareRoute(new File([await exported(route)], 'course.kml'), RULES)
    if (!back.ok) throw back.error
    expect(waypoints(back.route)).toEqual(waypoints(route))
    expect(waypoints(back.route).map(({ name }) => name)).toEqual(['SP', 'TP 1', 'TP 2', 'TP 3', 'FP'])
    expect(back.route.leftSegments).toEqual(route.leftSegments)
    expect(back.route.gates).toEqual(route.gates)
    expect(back.warnings).toEqual(warnings)
    expect(creditsOf(back.route.geojson)).toEqual([OSM_CREDIT, 'Somebody & Co. <maps>'])
    // Opened for editing, it still knows which leg has no corridor.
    const drawing = drawingFromCourse({ geojson: back.route.geojson!, waypoints: waypoints(back.route), warnings: back.warnings })!
    expect(drawing.legs.map(({ scenic, line }) => [scenic, line])).toEqual(DRAWING.legs.map(({ scenic, line }) => [scenic, line]))
  })

  it('has its credits in the file where a reader shows them, and its scenic legs look different', async () => {
    const doc = new DOMParser().parseFromString(await exported(computed().route), 'application/xml')
    const own = Array.from(doc.querySelector('Document')!.children)
    expect(own.map(({ localName }) => localName).slice(0, 2)).toEqual(['name', 'description'])
    expect(own[1].textContent).toBe(`${OSM_CREDIT}, Somebody & Co. <maps>`)
    const looks = Array.from(doc.querySelectorAll('Placemark')).flatMap((one) =>
      (one.querySelector(`Data[name="${LEG_PROPERTY.order}"]`) ? [one.querySelector('styleUrl')!.textContent] : []))
    expect(looks).toEqual(['#scenicLine', '#routeLine', '#routeLine', '#routeLine'])
    expect(doc.querySelector('#scenicLine')).not.toBeNull()
    // The order the KML schema asks for; Google Earth skips what is out of it.
    const leg = doc.querySelector(`Data[name="${LEG_PROPERTY.order}"]`)!.closest('Placemark')!
    expect(Array.from(leg.children).map(({ localName }) => localName)).toEqual(['styleUrl', 'ExtendedData', 'LineString'])
  })

  it('is refused when its legs would only be guessed; in a file the same is a warning', () => {
    const { geojson } = drawingToGeojson(DRAWING, null)
    const broken: FeatureCollection = { ...geojson, features: geojson.features.map((one) =>
      (one.properties?.[LEG_PROPERTY.order] === 2 ? { ...one, properties: { ...one.properties, [LEG_PROPERTY.order]: 7 } } : one)) }
    expect(prepareCourse(broken, RULES, { isDrawn: true })).toMatchObject({ ok: false, reason: 'build' })
    const file = prepareCourse(broken, RULES)
    expect(file.ok && file.warnings[0]).toEqual({ key: 'wrongLegs' })
  })
})

describe('the course on the map and on the print', () => {
  const [track] = courseOverlays(computed().route, 'rally')
  const layers = lineLayers(track)

  it('credits its lines', () => {
    expect(track.credit).toBe(`${OSM_CREDIT}, Somebody & Co. <maps>`)
  })

  // 2026-12-31: the licence of OpenStreetMap asks for a link where one can be clicked.
  it('links OpenStreetMap on the screen, and lets nothing from a file be read as HTML', () => {
    const shown = document.createElement('div')
    shown.innerHTML = creditHtml(track.credit!)
    expect(shown.textContent).toBe(track.credit)
    expect(Array.from(shown.children, (one) => [one.tagName, one.getAttribute('href'), one.textContent])).toEqual([['A', 'https://www.openstreetmap.org/copyright', OSM_CREDIT]])
  })

  it('draws every leg once, the scenic ones dashed, also after a KML turned their mark into a text', () => {
    // The two filters are read as the map libraries do.
    const read = (filter: unknown, properties: Record<string, unknown>): unknown => {
      if (!Array.isArray(filter)) return filter
      const [operator, ...values] = filter as [string, ...unknown[]]
      const of = values.map((value) => read(value, properties))
      if (operator === '!') return !of[0]
      if (operator === '==') return of[0] === of[1]
      if (operator === 'downcase') return String(of[0]).toLowerCase()
      if (operator === 'to-string') return of[0] === null || of[0] === undefined ? '' : String(of[0])
      if (operator === 'get') return properties[of[0] as string]
      throw new Error(operator)
    }
    const drawnBy = (scenic: unknown) => layers.filter((layer) => read('filter' in layer ? layer.filter : true, { [LEG_PROPERTY.scenic]: scenic })).map(({ id }) => id)
    expect([true, 'true', 'TRUE', false, 'false', undefined].map(drawnBy)).toEqual([
      ...Array(3).fill(['uploaded-geojson-line-dashed']), ...Array(3).fill(['uploaded-geojson-line']),
    ])
    expect(layers.map(({ paint }) => 'line-dasharray' in paint)).toEqual([false, true])
    expect((track.data as FeatureCollection<LineString>).features.some(({ properties }) => properties?.[LEG_PROPERTY.scenic])).toBe(true)
  })
})
