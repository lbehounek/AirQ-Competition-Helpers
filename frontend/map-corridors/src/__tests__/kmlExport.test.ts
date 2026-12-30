import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'
import { appendFeaturesToKML } from '../utils/kmlMerge'
import { parseTextToGeoJSON } from '../parsers/detect'
import { computeRoute } from '@airq/shared-route-core'
import { DISCIPLINE_CONFIGS } from '@airq/shared-route-core'
import { findNamedPoints } from '../../../shared-route-core/src/corridors/preciseCorridor'
import type { Feature, FeatureCollection } from 'geojson'

function loadFixtureText(name: string): string {
  return readFileSync(join(__dirname, '../../../shared-route-core/__tests__/fixtures', name), 'utf-8')
}

describe('appendFeaturesToKML', () => {
  it('uses bright yellow ABGR for labelPoint style', () => {
    const kml = loadFixtureText('RED.kml')
    const empty: FeatureCollection = { type: 'FeatureCollection', features: [] }
    const result = appendFeaturesToKML(kml, empty, 'test_export')
    // ff00ffff = bright yellow in KML ABGR (RGB #FFFF00 → ABGR ff00ffff)
    expect(result).toContain('ff00ffff')
  })

  it('photo markers appear under track_photos folder using label-only name', () => {
    const kml = loadFixtureText('RED.kml')
    const markers: FeatureCollection = {
      type: 'FeatureCollection',
      features: [{
        // Callers now pass `label` as the display name and drop the " - photo"
        // fallback suffix (feedback 2026-04-18).
        type: 'Feature',
        properties: { name: 'A', role: 'track_photos', label: 'A' },
        geometry: { type: 'Point', coordinates: [14.0, 50.0] }
      }]
    }
    const result = appendFeaturesToKML(kml, markers, 'test_export')
    expect(result).toContain('track_photos')
    expect(result).toContain('<name>A</name>')
    expect(result).not.toContain('- photo')
  })

  it('photo markers carry a dedicated photoMarker style with the yellow-pushpin icon', () => {
    // Feedback 2026-04-23: the shared `labelPoint` style rendered as a grey
    // placeholder in some KML viewers (missing <Icon href>). Regression
    // would silently bring that bug back — assert both the style definition
    // and the per-placemark styleUrl.
    const kml = loadFixtureText('RED.kml')
    const markers: FeatureCollection = {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { name: 'A', role: 'track_photos', label: 'A' },
        geometry: { type: 'Point', coordinates: [14.0, 50.0] },
      }],
    }
    const result = appendFeaturesToKML(kml, markers, 'test_export')
    // Assert the href we emit, scoped to the photoMarker style block so the
    // fixture's own (pre-existing, out-of-our-control) http:// references
    // don't pollute the check.
    const photoStyle = result.match(/<Style id="photoMarker">[\s\S]*?<\/Style>/)
    expect(photoStyle).not.toBeNull()
    expect(photoStyle![0]).toContain('ylw-pushpin.png')
    expect(photoStyle![0]).toContain('https://maps.google.com/mapfiles/kml/pushpin/ylw-pushpin.png')
    expect(photoStyle![0]).not.toContain('<href>http://')
    // The photo marker references it via styleUrl.
    expect(result).toMatch(/<styleUrl>#photoMarker<\/styleUrl>/)
  })

  it('does NOT include corridor features when only markers are passed', () => {
    const kml = loadFixtureText('RED.kml')
    const markers: FeatureCollection = {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { name: 'A', role: 'track_photos' },
        geometry: { type: 'Point', coordinates: [14.0, 50.0] }
      }]
    }
    const result = appendFeaturesToKML(kml, markers, 'test_export')
    // Should not contain corridor-specific content
    expect(result).not.toContain('role">corridor')
    expect(result).not.toContain('role">gate')
    expect(result).not.toContain('role">exact')
  })

  it('preserves original KML content including SC gates', () => {
    const kml = loadFixtureText('RED_SC.kml')
    const empty: FeatureCollection = { type: 'FeatureCollection', features: [] }
    const result = appendFeaturesToKML(kml, empty, 'test_export')
    // Original KML should be preserved — check SC-related coordinates are still there
    // SC 01 point is at coordinates in the original
    expect(result).toContain('SC 01')
    expect(result).toContain('SC 14')
    // Original LineStrings should be preserved
    expect(result).toContain('15.096075,50.015613')
  })

  it('works with empty features array (no markers)', () => {
    const kml = loadFixtureText('RED.kml')
    const empty: FeatureCollection = { type: 'FeatureCollection', features: [] }
    const result = appendFeaturesToKML(kml, empty, 'test_export')
    // Should still produce valid KML with original content
    expect(result).toContain('<kml')
    expect(result).toContain('FP')
    expect(result).toContain('TP 1')
  })

  it('ground markers render without visible label text but preserve role + markerType', () => {
    // Feedback 2026-04-18: ground-marker <name> text cluttered Google Earth.
    // Callers now pass an empty name; we emit <name></name> and keep the
    // semantic type in ExtendedData (markerType) for round-tripping.
    const kml = loadFixtureText('RED.kml')
    const fc: FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: '', role: 'ground_markers', markerType: 'LETTER_A' },
          geometry: { type: 'Point', coordinates: [14.1, 50.1] }
        },
        {
          type: 'Feature',
          properties: { name: '', role: 'ground_markers', markerType: 'HOOK' },
          geometry: { type: 'Point', coordinates: [14.2, 50.2] }
        }
      ]
    }
    const result = appendFeaturesToKML(kml, fc, 'test_export')
    // Role still flows through via ExtendedData
    expect(result).toContain('ground_markers')
    // Empty <name> element is emitted (self-closing `<name/>` is also valid XML)
    // rather than falling through to the role fallback.
    expect(result).toMatch(/<name(?:\s*\/>|><\/name>)/)
    // And we don't leak the enum label into visible KML text
    expect(result).not.toContain('<name>LETTER_A</name>')
    expect(result).not.toContain('<name>HOOK</name>')
  })

  it('embeds a per-type IconStyle when groundMarkerIcons is passed', () => {
    // Feedback 2026-04-18: KML viewers should render the same shapes as screen
    // and print. appendFeaturesToKML takes an optional type → PNG-data-URI map
    // and creates one `<Style id="groundMarker_<TYPE>">` per type.
    const kml = loadFixtureText('RED.kml')
    const fc: FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { name: '', role: 'ground_markers', markerType: 'LETTER_A' },
          geometry: { type: 'Point', coordinates: [14.1, 50.1] }
        }
      ]
    }
    const pngUri = 'data:image/png;base64,AAAA'
    const result = appendFeaturesToKML(kml, fc, 'test_export', {
      groundMarkerIcons: { LETTER_A: pngUri }
    })
    // A style block for the type exists and points at the provided data URI.
    expect(result).toContain('groundMarker_LETTER_A')
    expect(result).toContain(pngUri)
    // LabelStyle scale=0 suppresses visible names even for viewers that
    // ignore empty <name> elements.
    expect(result).toMatch(/LabelStyle>[\s\S]*?<scale>0/)
    // The placemark uses the per-type style, not the default labelPoint.
    expect(result).toMatch(/styleUrl>#groundMarker_LETTER_A/)
    // markerType is preserved in ExtendedData for round-tripping.
    expect(result).toContain('markerType')
  })

  it('XML-escapes attacker-controlled characters in ground marker names', () => {
    // Even though sanitizeGroundMarkers filters unknown types at the session boundary,
    // the KML layer must defense-in-depth escape any string that ends up in <name>.
    const kml = loadFixtureText('RED.kml')
    const fc: FeatureCollection = {
      type: 'FeatureCollection',
      features: [{
        type: 'Feature',
        properties: { name: '<script>x</script>&"', role: 'ground_markers' },
        geometry: { type: 'Point', coordinates: [14, 50] }
      }]
    }
    const result = appendFeaturesToKML(kml, fc, 'test_export')
    expect(result).not.toContain('<script>x</script>')
  })
})

const EMPTY: FeatureCollection = { type: 'FeatureCollection', features: [] }
const feature = (type: 'Point' | 'LineString', properties: Record<string, unknown>, coordinates: unknown): Feature =>
  ({ type: 'Feature', properties, geometry: { type, coordinates } } as Feature)
const collection = (...features: Feature[]): FeatureCollection => ({ type: 'FeatureCollection', features })
const parse = (kml: string) => new DOMParser().parseFromString(kml, 'application/xml')
/** Direct child of an element, by tag. */
const child = (el: Element, tag: string) => [...el.children].find(c => c.localName === tag)

// LMC-03: the name of the competition went to the first <name> in the file. In all
// our courses that is the start point, so the exported route had no SP.
describe('the name of the document (2026-12-29)', () => {
  it.each(['RED.kml', 'RED_SC.kml', 'MZB_2026_RED.kml', 'RF_RED.kml', 'RF_2_RED.kml'])('never renames a point of %s', (file) => {
    const source = loadFixtureText(file)
    const namesOf = (kml: string) => [...parse(kml).querySelectorAll('Placemark > name')].map(n => n.textContent)
    const result = appendFeaturesToKML(source, EMPTY, 'Plzeň 2026')
    expect(namesOf(result)).toEqual(namesOf(source))
    expect(child(parse(result).querySelector('Document')!, 'name')?.textContent).toBe('Plzeň 2026')
  })

  const NS = 'xmlns="http://www.opengis.net/kml/2.2"'
  const POINT = '<Placemark><name>SP</name><Point><coordinates>14,50</coordinates></Point></Placemark>'
  it.each([
    ['replaces its own, wherever it stands', `<kml ${NS}><Document><open>1</open><name>Old</name><Folder><name>F</name>${POINT}</Folder></Document></kml>`, ['F', 'SP']],
    ['skips the one of a folder', `<kml ${NS}><Document><Folder><name>F</name>${POINT}</Folder></Document></kml>`, ['F', 'SP']],
    ['makes a document for a file without one', `<kml ${NS}><Folder><name>F</name>${POINT}</Folder></kml>`, ['F', 'SP']],
    ['skips a document nested in a folder', `<kml ${NS}><Folder><name>F</name><Document><name>Inner</name>${POINT}</Document></Folder></kml>`, ['F', 'Inner', 'SP']],
  ])('%s', (_what, source, others) => {
    const doc = parse(appendFeaturesToKML(source, EMPTY, 'New'))
    const root = child(doc.documentElement, 'Document')!
    expect(doc.documentElement.children).toHaveLength(1)
    expect([...root.children].filter(c => c.localName === 'name').map(c => c.textContent)).toEqual(['New'])
    expect([...doc.querySelectorAll('name')].map(n => n.textContent)).toEqual(['New', ...others])
  })
})

describe('what the author of the file wrote (2026-12-29)', () => {
  const SOURCE = `<?xml version="1.0" encoding="windows-1250"?>
<kml xmlns="http://earth.google.com/kml/2.1" xmlns:gx="http://www.google.com/kml/ext/2.2" xmlns:atom="http://www.w3.org/2005/Atom">
<!-- kreslil Jan -->
<Document id="d1">
  <atom:author><atom:name>Jan Dvořák</atom:name></atom:author>
  <Style id="moje"><LineStyle><color>ff112233</color><width>7</width></LineStyle></Style>
  <StyleMap id="mapa"><Pair><key>normal</key><styleUrl>#moje</styleUrl></Pair></StyleMap>
  <Schema name="s" id="s1"><SimpleField name="vyska" type="int"/></Schema>
  <Folder><name>Body</name>
    <Placemark id="p1"><name>SP</name><description><![CDATA[<b>Start</b> & cíl]]></description><gx:balloonVisibility>1</gx:balloonVisibility>
      <ExtendedData><Data name="role"><displayName>Role</displayName><value>vedoucí</value></Data><SchemaData schemaUrl="#s1"><SimpleData name="vyska">300</SimpleData></SchemaData></ExtendedData>
      <Point><coordinates>14,50,0</coordinates></Point></Placemark>
  </Folder>
  <Folder><name>track_photos</name></Folder>
</Document>
</kml>`

  it('survives: styles, folders, namespaces, notes and extended data', () => {
    const out = parse(appendFeaturesToKML(SOURCE, collection(
      feature('Point', { name: 'A', role: 'track_photos' }, [14, 50]),
      feature('LineString', { segment: '5NM-after-SP→TP 1' }, [[14, 50], [14.1, 50]]),
    ), 'Nový'))
    const source = parse(SOURCE)
    // Every element of the author's is there, in the same words.
    for (const selector of ['#moje', '#mapa', '#s1', '#p1']) {
      expect(new XMLSerializer().serializeToString(out.querySelector(selector)!))
        .toBe(new XMLSerializer().serializeToString(source.querySelector(selector)!))
    }
    expect(out.querySelector('author')?.textContent).toBe('Jan Dvořák')
    expect(out.querySelector('Document')?.id).toBe('d1')
    expect(out.documentElement.getAttribute('xmlns:gx')).toBe('http://www.google.com/kml/ext/2.2')
    expect(out.querySelector('#p1')!.parentElement!.querySelector('name')!.textContent).toBe('Body')
    // Additions speak the namespace of the file; Earth ignores a mixture.
    const foreign = [...out.querySelectorAll('Document *')].filter(e => e.namespaceURI !== 'http://earth.google.com/kml/2.1')
    expect(foreign.map(e => e.tagName)).toEqual(['atom:author', 'atom:name', 'gx:balloonVisibility'])
  })

  it('is saved as UTF-8 and says so', () => {
    const result = appendFeaturesToKML(SOURCE, EMPTY, 'Nový')
    expect(result.startsWith('<?xml version="1.0" encoding="UTF-8"?>\n<kml')).toBe(true)
    expect(result.match(/<\?xml/g)).toHaveLength(1)
  })

  it('stays readable when a name carries a control character', () => {
    const result = appendFeaturesToKML(SOURCE, collection(feature('Point', { name: 'Most\u000B\uD83D &\u0000 řeka 🏁', role: 'track_photos' }, [14, 50])), 'N')
    expect(parse(result).querySelector('parsererror')).toBeNull()
    expect([...parse(result).querySelectorAll('Placemark > name')].map(n => n.textContent)).toContain('Most & řeka 🏁')
  })
})

// LMC-04: a photo named like a turning point was read as one, in the middle of
// the route, and the exported corridors were drawn as a second track.
describe('an exported file loaded as the route (2026-12-29)', () => {
  const route = (kml: string) => computeRoute(parseTextToGeoJSON(kml, 'x.kml'), DISCIPLINE_CONFIGS.rally)
  const additions = collection(
    feature('Point', { name: 'TP1 (DSC_0123.JPG)', role: 'track_photos' }, [13.7, 50]),
    feature('Point', { name: 'SP', role: 'track_photos' }, [13.7, 50]),
    feature('Point', { name: 'TP 3', role: 'ground_markers', markerType: 'HOOK' }, [13.7, 50]),
    feature('LineString', { segment: '5NM-after-SP→TP 1' }, [[13.7, 50], [13.9, 50.1], [14, 50.2]]),
    feature('LineString', { role: 'gate' }, [[13.7, 50], [13.71, 50.1]]),
    // Written by versions before 2.1.0 next to the original points.
    feature('Point', { name: 'TP 2', role: 'exact' }, [13.7, 50]),
  )

  it('ignores the photos, signs, corridors and gates of the export', () => {
    const source = loadFixtureText('RED.kml')
    const before = route(source)
    const after = route(appendFeaturesToKML(source, additions, 'RED'))
    expect(after.warnings).toEqual(before.warnings)
    expect(after.route).toEqual(before.route)
    expect(findNamedPoints(after.route.geojson!).tps.map(t => t.name)).toEqual(['TP 1', 'TP 2', 'TP 3', 'TP 4', 'TP 5'])
  })

  it('keeps the identity of a clean route, so the recompute of the app ends', () => {
    const clean = parseTextToGeoJSON(loadFixtureText('RED.kml'), 'x.kml')
    expect(computeRoute(clean, DISCIPLINE_CONFIGS.rally).route.geojson).toBe(clean)
  })

  it('respects a field called role that is not ours', () => {
    const line = feature('LineString', { role: 'track_photos' }, [[13.7, 50], [13.9, 50.1]])
    const point = feature('Point', { name: 'SP', role: 'waypoint' }, [13.7, 50])
    const mixed = collection(line, point)
    expect(computeRoute(mixed, DISCIPLINE_CONFIGS.rally).route.geojson).toBe(mixed)
  })

  it('exports again without the pins of the first export', () => {
    const first = appendFeaturesToKML(loadFixtureText('RED.kml'), additions, 'RED')
    const second = parse(appendFeaturesToKML(first, collection(feature('Point', { name: 'B', role: 'track_photos' }, [14, 50])), 'RED'))
    const own = [...second.querySelectorAll('Placemark')].filter(p => p.querySelector('Data'))
    expect(own.map(p => p.querySelector('name')!.textContent)).toEqual(['B'])
    // The empty folder of the corridors is gone as well.
    expect([...second.querySelectorAll('Folder > name')].map(n => n.textContent)).toEqual(['track_photos'])
  })
})
