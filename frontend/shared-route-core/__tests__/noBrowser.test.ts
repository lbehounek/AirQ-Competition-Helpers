// @vitest-environment node
// The calculation has to run without a browser: that is what makes it usable outside
// the map and testable on its own. Checked twice, because each check misses something:
// the run in Node misses a branch it does not take, the search misses a dependency.

import { readdirSync, readFileSync } from 'fs'
import { join } from 'path'
import type { FeatureCollection } from 'geojson'
import { describe, expect, it } from 'vitest'
import { buildCourseMatcher, computeRoute, corridorConfig } from '../src'

const SRC = join(__dirname, '..', 'src')
const SOURCES = readdirSync(SRC, { recursive: true, encoding: 'utf-8' }).filter(f => f.endsWith('.ts'))

/** A source without its comments, which may name anything. */
const codeOf = (file: string) =>
  readFileSync(join(SRC, file), 'utf-8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1')

describe('the package needs no browser', () => {
  it.each(SOURCES)('%s names nothing of the browser, React or the map', file => {
    const code = codeOf(file)
    expect(code).not.toMatch(/\b(window|document|navigator|localStorage|DOMParser|XMLSerializer|electronAPI)\s*[.(?[]/)
    const imported = [...code.matchAll(/from '([^'.][^']*)'/g)].map(m => m[1])
    expect(imported.filter(name => !/^(@airq\/shared-(discipline|handoff|route-network)|@turf\/[a-z-]+|@tmcw\/togeojson|geojson)$/.test(name))).toEqual([])
  })

  it('builds a route and matches a photo in plain Node', () => {
    expect(typeof globalThis.document).toBe('undefined')
    const point = (name: string, lng: number) =>
      ({ type: 'Feature' as const, properties: { name }, geometry: { type: 'Point' as const, coordinates: [lng, 49] } })
    const course: FeatureCollection = {
      type: 'FeatureCollection',
      features: [
        { type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: [[14, 49], [14.2, 49], [14.4, 49]] } },
        point('SP', 14), point('TP1', 14.2), point('FP', 14.4),
      ],
    }
    const rules = corridorConfig('rally', false)
    const { route } = computeRoute(course, rules)
    const { match } = buildCourseMatcher(route, rules)
    expect(match([{ id: 'p', lng: 14.3, lat: 49.0005 }]).p?.startName).toBe('TP1')
  })
})
