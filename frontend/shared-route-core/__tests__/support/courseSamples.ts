// Points along a real course file whose leg is known without the code under test.

import { expect } from 'vitest'
import type { FeatureCollection, GeoJSON, LineString } from 'geojson'
import { nearestPointOnLine } from '@turf/nearest-point-on-line'
import { lineString, point, polygon } from '@turf/helpers'
import { booleanPointInPolygon } from '@turf/boolean-point-in-polygon'
import { buildContinuousTrack, calculateDistance } from '../../src/corridors/segments'
import type { Course } from './courseMatcher'

type LonLat = [number, number]
export type Sample = { id: string; lng: number; lat: number; leg: number; fromStartM: number; toEndM: number }

/**
 * Points every `stepM` along the drawn course, each with the leg it lies on.
 *
 * The leg comes from the distance along the WHOLE course, not from `buildLegTracks`,
 * so the expectation does not repeat the code under test. Valid for the shipped
 * files, which are drawn in order and never cross themselves.
 */
export function samplesAlongCourse(course: Course, stepM: number): Sample[] {
  const track = buildContinuousTrack(course.route.geojson!).map(c => [c[0], c[1]] as LonLat)
  const line = lineString(track)
  const reached = course.waypoints.map(w =>
    nearestPointOnLine(line, point(w.coord)).properties.location! * 1000)
  expect(reached, 'the course is drawn in the order it is flown').toEqual([...reached].sort((a, b) => a - b))

  const out: Sample[] = []
  let alongM = 0
  for (let i = 1; i < track.length; i++) {
    const [a, b] = [track[i - 1], track[i]]
    const lengthM = calculateDistance(a, b)
    for (let d = 0; d < lengthM; d += stepM) {
      const at = alongM + d
      const leg = reached.filter(m => m <= at).length - 1
      if (leg < 0 || leg >= course.waypoints.length - 1) continue
      const t = d / lengthM
      out.push({
        id: String(out.length), lng: a[0] + (b[0] - a[0]) * t, lat: a[1] + (b[1] - a[1]) * t,
        leg, fromStartM: at - reached[leg], toEndM: reached[leg + 1] - at,
      })
    }
    alongM += lengthM
  }
  return out
}

/** At a waypoint two legs meet; within this distance either of them is right. */
const AT_WAYPOINT_M = 2
/**
 * After a sharp turn the new leg first runs back through the end of the previous
 * corridor. Photos there belong to that corridor (the new leg has none in its
 * first mile), so the previous turning point is right for them. The
 * longest such stretch in the shipped files is 520 m, after CP 13 of RF_RED.
 */
export const TURN_ZONE_M = 600

/**
 * The samples `course` gives to another leg than they lie on, as readable text.
 * `original` is the course the samples come from; `course` may be a changed copy
 * of its file, which then has other corridors.
 */
export function wrongLegs(course: Course, original: Course, samples: readonly Sample[]): string[] {
  const names = original.waypoints.map(w => w.name)
  const matches = course.match(samples)
  const inCorridorOf = (startName: string, p: Sample) => original.corridors.some(c =>
    c.startName === startName && booleanPointInPolygon([p.lng, p.lat], polygon([c.ring])))
  return samples.flatMap(s => {
    const got = matches[s.id]?.startName
    if (got === names[s.leg] || s.fromStartM <= AT_WAYPOINT_M || s.toEndM <= AT_WAYPOINT_M) return []
    const previous = names[s.leg - 1]
    if (s.fromStartM <= TURN_ZONE_M && got === previous && inCorridorOf(previous, s)) return []
    return [`${names[s.leg]} +${Math.round(s.fromStartM)} m → ${got}`]
  })
}

type Line = FeatureCollection['features'][number] & { geometry: LineString }
const isLine = (f: FeatureCollection['features'][number]): f is Line => f.geometry?.type === 'LineString'

/** How many lines a course file holds, gates and decorations included. */
export const lineCount = (file: GeoJSON): number => (file as FeatureCollection).features.filter(isLine).length

/**
 * A copy of a course file with its lines stored in the given order; `order[i]` is
 * the original number of the i-th line and `reversed` says which are drawn from the
 * other end. Everything else stays where it is.
 */
export function withLines(file: GeoJSON, order: readonly number[], reversed: (line: number) => boolean): GeoJSON {
  const { features } = file as FeatureCollection
  const lines = features.filter(isLine)
  const next = order.map((k): Line => {
    const { geometry } = lines[k]
    const coordinates = reversed(k) ? [...geometry.coordinates].reverse() : geometry.coordinates
    return { ...lines[k], geometry: { ...geometry, coordinates } }
  })
  return { type: 'FeatureCollection', features: features.map(f => (isLine(f) ? next.shift()! : f)) }
}
