/**
 * Regressions of 2026-12-29 (LMC-03, LMC-04, LMC-13): a KML exported by the app
 * and loaded again as the route must give the same course. It used to come back
 * without its start point and without any corridor, a photo called "TP1" became
 * a turning point, and a route from a GPX could not be exported at all.
 *
 * Every course file in the repository goes through export and import, both from
 * its original text and from the parsed route alone (as if it had come as a GPX).
 */
import { existsSync, readdirSync, readFileSync } from 'fs'
import { basename, join } from 'path'
import { describe, expect, it, vi } from 'vitest'
import type { Feature, FeatureCollection, LineString } from 'geojson'
import { buildCourseMatcher, DISCIPLINE_CONFIGS, type GroundMarker, type PhotoMarker } from '@airq/shared-route-core'
import { findNamedPoints } from '../../../shared-route-core/src/corridors/preciseCorridor'
import type { Discipline } from '@airq/shared-discipline'
import { buildContinuousTrackWithSources } from '../../../shared-route-core/src/corridors/segments'
import { createKmlExport } from '../kmlExport/createKmlExport'
import { computeRoute } from '@airq/shared-route-core'
import { prepareRoute, type PreparedRoute } from '../routeImport/prepareRoute'

// jsdom draws no images; the icons are a matter of groundMarkerPng.test.ts.
vi.mock('../utils/groundMarkerPng', () => ({
  rasterizeGroundMarkerSet: async (types: string[]) => ({
    icons: Object.fromEntries(types.map(t => [t, 'data:image/png;base64,AAAA'])), failed: [],
  }),
}))

const REPO = join(__dirname, '../../../..')
const COURSES = ['.', 'doc', 'frontend/desktop/e2e/fixtures', 'frontend/shared-route-core/__tests__/fixtures', 'frontend/shared-route-core/__tests__/fixtures/gpx']
  .map(dir => join(REPO, dir))
  .filter(existsSync)
  .flatMap(dir => readdirSync(dir).filter(f => /\.(kml|gpx)$/i.test(f)).map(f => join(dir, f)))
const CASES = COURSES.flatMap(path => (['rally', 'precision'] as const).map(discipline =>
  ({ file: path.slice(REPO.length + 1), path, discipline })))

type Loaded = Extract<PreparedRoute, { ok: true }>

/** Import a text the way a dropped file is imported. */
async function load(text: string, name: string, discipline: Discipline): Promise<Loaded> {
  const result = await prepareRoute(new File([text], name), DISCIPLINE_CONFIGS[discipline])
  if (!result.ok) throw new Error(`${name}: ${result.reason} ${String(result.error)}`)
  return result
}

/** Points on and beside the whole track, where photos are taken. */
const besideTrack = (track: ReadonlyArray<[number, number, number?]>) => track.flatMap(([lng, lat], i) => {
  const [toLng, toLat] = track[i + 1] ?? [lng, lat]
  return [[lng, lat], [(lng + toLng) / 2 + 0.002, (lat + toLat) / 2 - 0.001]]
}).map(([lng, lat], i) => ({ id: `q${i}`, lng, lat }))

/** Everything the application derives from a route file. */
function course({ route: { geojson, ...built }, warnings }: Pick<Loaded, 'route' | 'warnings'>, discipline: Discipline) {
  const { track, gapAfterIndex, sourceSegIdx, dashedSegmentIndices, diagnostics } = buildContinuousTrackWithSources(geojson!)
  return {
    points: findNamedPoints(geojson!),
    // Corridors, gates and exact points with every coordinate and name.
    built,
    track, gapAfterIndex, sourceSegIdx, diagnostics,
    dashed: [...dashedSegmentIndices],
    warnings,
    // The turning point each photo is printed with on the answer sheet (2026-12-30).
    fromTp: buildCourseMatcher({ geojson, ...built }, DISCIPLINE_CONFIGS[discipline]).match(besideTrack(track)),
  }
}

/** The same line drawn from the other end. */
const turned = (line: Feature): Feature =>
  ({ ...line, geometry: { type: 'LineString', coordinates: [...(line.geometry as LineString).coordinates].reverse() } })
/** An order without a system, but the same in every run. */
const shuffleKey = (line: Feature): number => ((line.geometry as LineString).coordinates[0][0] * 1e6) % 97

const photo = (id: string, name: string, lng: number, lat: number, more: Partial<PhotoMarker> = {}): PhotoMarker =>
  ({ id, name, lng, lat, ...more })

/** Photos called like the points of the course, some of them right on the track. */
const PHOTOS: readonly PhotoMarker[] = [
  photo('p1', 'SP', 13.5, 50),
  photo('p2', 'FP', 13.6, 50.01),
  photo('p3', 'DSC_0123.JPG', 13.879178, 50.219208, { photoId: 'a.jpg', displayName: 'TP1', flag: 'pick-turning' }),
  photo('p4', 'TP 99', 13.7, 50.02, { photoId: 'b.jpg', label: 'A' }),
  photo('p5', 'CP 2 "Kostel" & <věž>', 13.8, 50.03),
]
const SIGNS: readonly GroundMarker[] = [{ id: 'g1', type: 'LETTER_A', lng: 13.55, lat: 50.05 } as GroundMarker]

/** Export a loaded route with the photos and signs on it. */
const exported = (from: Loaded, original: boolean, discipline: Discipline) => createKmlExport({
  originalKml: original ? from.originalKml : null,
  route: from.route.geojson,
  corridorLines: [from.route.leftSegments, discipline === 'precision' ? null : from.route.rightSegments, from.route.gates],
  markers: PHOTOS,
  groundMarkers: SIGNS,
  docName: 'Plzeň & <okolí> "2026"',
})

const names = (kml: string) =>
  [...new DOMParser().parseFromString(kml, 'application/xml').querySelectorAll('Placemark > name')].map(n => n.textContent)
const count = (fc: unknown) => (fc as FeatureCollection | null)?.features.length ?? 0

describe('KML round trip (2026-12-29)', () => {
  it('covers every course of the repository', () => {
    const found = COURSES.map(c => basename(c))
    for (const file of ['RED.kml', 'RED_SC.kml', 'BLUE.kml', 'route.kml', 'MZB_2026_RED.kml', 'RF_RED.kml', 'RF_2_RED.kml', 'course.gpx']) {
      expect(found).toContain(file)
    }
  })

  describe.each(CASES)('$file, $discipline', ({ path, discipline }) => {
    const text = readFileSync(path, 'utf-8')
    const isKml = path.endsWith('.kml')

    it.each([
      ...(isKml ? [{ from: 'its original', original: true }] : []),
      { from: 'the parsed route', original: false },
    ])('is unchanged after two exports from $from', async ({ original }) => {
      const source = await load(text, basename(path), discipline)
      const before = course(source, discipline)
      // Without these the comparison below could agree on nothing at all.
      expect(before.points.sp).toBeDefined()
      expect(before.points.fp).toBeDefined()
      expect(before.points.tps.length).toBeGreaterThan(1)
      expect(count(source.route.leftSegments)).toBeGreaterThan(0)

      const first = await exported(source, original, discipline)
      expect(first.fromOriginal).toBe(original)
      const again = await load(first.kml, 'export.kml', discipline)
      expect(course(again, discipline)).toEqual(before)
      expect(again.ignoredPins).toBe(PHOTOS.length + SIGNS.length)

      // The export is a KML now, so the second round starts from its text.
      const second = await exported(again, true, discipline)
      expect(second.fromOriginal).toBe(true)
      expect(course(await load(second.kml, 'export.kml', discipline), discipline)).toEqual(before)
      // Not one photo, sign or corridor twice.
      expect(names(second.kml).sort()).toEqual(names(first.kml).sort())
      const third = await exported(await load(second.kml, 'export.kml', discipline), true, discipline)
      expect(third.kml).toBe(second.kml)
    })
  })

  // 2026-12-30: the export was written against the older reading of the lines. Dashes are now
  // joined in any order and direction, and a gate may cross the route in one of its points,
  // so the file must keep the order, the direction and every single point.
  it.each<[string, (lines: Feature[]) => Feature[]]>([
    ['stored backwards', (lines) => [...lines].reverse()],
    ['drawn backwards', (lines) => lines.map(turned)],
    ['drawn and stored at random', (lines) => [...lines]
      .sort((a, b) => shuffleKey(a) - shuffleKey(b)).map((line, i) => (i % 2 ? turned(line) : line))],
  ])('keeps dashed legs %s', async (_how, rearrange) => {
    const { route } = await load(readFileSync(join(__dirname, '../../../shared-route-core/__tests__/fixtures/MZB_2026_RED.kml'), 'utf-8'), 'MZB.kml', 'rally')
    const { features } = route.geojson as FeatureCollection
    const isLine = (f: Feature) => f.geometry?.type === 'LineString'
    const source: Loaded = {
      ok: true, originalKml: null, ignoredPins: 0,
      ...computeRoute({
        type: 'FeatureCollection', features: [...rearrange(features.filter(isLine)), ...features.filter((f) => !isLine(f))],
      }, DISCIPLINE_CONFIGS.rally),
    }
    const before = course(source, 'rally')
    expect(before.dashed.length).toBeGreaterThan(0)
    expect(Object.values(before.fromTp).filter(Boolean).length).toBeGreaterThan(20)
    const again = await load((await exported(source, false, 'rally')).kml, 'export.kml', 'rally')
    expect(course(again, 'rally')).toEqual(before)
  })

  it('keeps a gate that crosses the route exactly in one of its points', async () => {
    const line = (...coordinates: number[][]): Feature => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates } })
    const point = (name: string, lng: number, lat: number): Feature => ({ type: 'Feature', properties: { name }, geometry: { type: 'Point', coordinates: [lng, lat] } })
    const at = [14, 14.3, 14.6, 14.9]
    const gate = (lng: number) => line([lng, 49.995], [lng, 50], [lng, 50.005])
    const source: Loaded = {
      ok: true, originalKml: null, ignoredPins: 0,
      ...computeRoute({
        type: 'FeatureCollection',
        features: [
          ...at.map(gate), line(...[13.95, ...at, 14.95].map((lng) => [lng, 50])),
          ...['SP', 'TP 1', 'TP 2', 'FP'].map((name, i) => point(name, at[i], 50.001)),
        ],
      }, DISCIPLINE_CONFIGS.rally),
    }
    const before = course(source, 'rally')
    expect(before.warnings.map((w) => w.key)).toEqual([])
    const again = await load((await exported(source, false, 'rally')).kml, 'export.kml', 'rally')
    expect(course(again, 'rally')).toEqual(before)
  })

  it('keeps the names, notes and heights of a GPX', async () => {
    const source = await load(readFileSync(join(__dirname, '../../../shared-route-core/__tests__/fixtures/gpx/course.gpx'), 'utf-8'), 'course.gpx', 'rally')
    expect(source.originalKml).toBeNull()
    const { kml } = await exported(source, false, 'rally')
    const again = await load(kml, 'export.kml', 'rally')
    expect(findNamedPoints(again.route.geojson!).tps.map(p => p.name))
      .toEqual(['TP 1 "Říčany" & <most>', "TP 2 – Žďár, O'Brien", 'TP-3', 'TP4', 'TP 5'])
    const features = (again.route.geojson as FeatureCollection).features
    expect(features.find(f => f.properties?.name === 'SP'))
      .toMatchObject({ properties: { description: 'Start & brána "A"' }, geometry: { coordinates: [14.035499, 50.140517, 310.5] } })
    expect(features.map(f => f.properties?.name)).toContain('Trať červená')
    expect(names(kml)).toContain('CP 2 "Kostel" & <věž>')
  })

  it('has the corridors of the map in a file built from the route, and adds none to a foreign file', async () => {
    const source = await load(readFileSync(join(__dirname, '../../../shared-route-core/__tests__/fixtures/RED.kml'), 'utf-8'), 'RED.kml', 'rally')
    const built = names((await exported(source, false, 'rally')).kml)
    expect(built.filter(n => n === '5NM-after-SP→TP 1')).toHaveLength(2)
    expect(built.filter(n => n === 'gate')).toHaveLength(count(source.route.gates))
    expect(names((await exported(source, true, 'rally')).kml).some(n => n?.includes('→') || n === 'gate')).toBe(false)
  })

  it('gives a map without a route a valid file, which is no route', async () => {
    const { kml } = await createKmlExport({
      originalKml: null, route: null, corridorLines: [null, null, null], markers: PHOTOS, groundMarkers: SIGNS, docName: 'Jen fotky',
    })
    expect(names(kml)).toHaveLength(PHOTOS.length + SIGNS.length)
    expect(await prepareRoute(new File([kml], 'x.kml'), DISCIPLINE_CONFIGS.rally)).toMatchObject({ ok: false, reason: 'noTrack' })
  })

  it.each([
    ['damaged', '<kml><Document>'],
    ['a GPX saved as .kml', readFileSync(join(__dirname, '../../../shared-route-core/__tests__/fixtures/gpx/course.gpx'), 'utf-8')],
  ])('builds the file from the route when the original is %s', async (_what, originalKml) => {
    const source = await load(readFileSync(join(__dirname, '../../../shared-route-core/__tests__/fixtures/RED.kml'), 'utf-8'), 'RED.kml', 'rally')
    const result = await exported({ ...source, originalKml }, true, 'rally')
    expect(result.fromOriginal).toBe(false)
    expect(course(await load(result.kml, 'x.kml', 'rally'), 'rally')).toEqual(course(source, 'rally'))
  })

  it('does not take a GPX saved as .kml for a KML original', async () => {
    const gpx = readFileSync(join(__dirname, '../../../shared-route-core/__tests__/fixtures/gpx/course.gpx'), 'utf-8')
    expect((await load(gpx, 'course.kml', 'rally')).originalKml).toBeNull()
  })

  // Every file was read as UTF-8, so "Žďár" became "��ár" on the map and in the export.
  it.each([
    ['windows-1250', 'windows-1250', [0x8e, 0xef, 0xe1, 0x72]],
    ['UTF-8 that declares windows-1250', 'windows-1250', [...new TextEncoder().encode('Žďár')]],
    ['UTF-8 without a declaration', null, [...new TextEncoder().encode('Žďár')]],
  ])('keeps Czech letters of a file in %s', async (_what, encoding, name) => {
    const ascii = (text: string) => new TextEncoder().encode(text)
    const [head, tail] = readFileSync(join(__dirname, '../../../shared-route-core/__tests__/fixtures/RED.kml'), 'utf-8')
      .replace(/<\?xml[^>]*\?>\s*/, '').split('<name>TP 1</name>')
    const file = new File([
      ascii(encoding ? `<?xml version="1.0" encoding="${encoding}"?>\n` : ''), ascii(head),
      ascii('<name>TP 1 '), new Uint8Array(name), ascii('</name>'), ascii(tail),
    ], 'RED.kml')
    const source = await prepareRoute(file, DISCIPLINE_CONFIGS.rally)
    if (!source.ok) throw new Error(source.reason)
    expect(findNamedPoints(source.route.geojson!).tps[0].name).toBe('TP 1 Žďár')
    const { kml } = await exported(source, true, 'rally')
    expect(names(kml)).toContain('TP 1 Žďár')
    expect(kml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')).toBe(true)
  })

  it('leaves out rejected photos', async () => {
    const source = await load(readFileSync(join(__dirname, '../../../shared-route-core/__tests__/fixtures/RED.kml'), 'utf-8'), 'RED.kml', 'rally')
    const { kml } = await createKmlExport({
      originalKml: null, route: source.route.geojson, corridorLines: [], groundMarkers: [], docName: 'x',
      markers: [photo('r', 'zamitnuta.jpg', 14, 50, { photoId: 'r.jpg', flag: 'reject' }), photo('k', 'nechana.jpg', 14, 50, { photoId: 'k.jpg' })],
    })
    expect(names(kml)).toContain('nechana.jpg')
    expect(names(kml)).not.toContain('zamitnuta.jpg')
  })
})
