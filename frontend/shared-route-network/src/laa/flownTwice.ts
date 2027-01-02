// Where a course is flown twice (LAA art. 2.10.3): one leg enters the corridor of another one,
// 500 m on each side of its axis. A crossing counts as well.

import { distanceM } from '../distance.ts'
import type { LngLat } from '../network.ts'
import { comesBackAt } from '../shape.ts'
import { turnBetween } from '../courseRules.ts'
import { asMeasured, LAA } from './limits.ts'

/** What the check has to know about a leg. */
export interface TwiceLeg {
  readonly points: readonly LngLat[]
  /** It goes along a road, a railway or a river: circling is not judged there (art. 2.10.3(h)). */
  readonly followsFeature?: boolean
}

/** Two legs, or one that comes back to itself (`legs` has its number twice), and the place where they are closest. */
export interface FlownTwice {
  readonly legs: readonly [number, number]
  readonly at: LngLat
  /** null for a leg that comes back to itself: only the place is known. */
  readonly apartM: number | null
  /** Both go along map features, where the rules are not clear; a screen can say so. */
  readonly alongFeatures: boolean
}

/** Legs are looked at in places this far apart. */
const STEP_M = 25
/** A leg that is this much of its own way away from a place, and beside it again, has come back. */
const LOOP_M = 2000
const METRES_PER_DEGREE = 111_195
const rad = Math.PI / 180

/** Metres between two places near each other. Flat and fast: it runs for every pair of places. */
const metresBetween = ([aLng, aLat]: LngLat, [bLng, bLat]: LngLat): number =>
  Math.hypot((bLng - aLng) * Math.cos(((aLat + bLat) / 2) * rad), bLat - aLat) * METRES_PER_DEGREE

/** Places along a line, `STEP_M` apart at most, with both ends. */
function placesAlong(points: readonly LngLat[]): LngLat[] {
  const places: LngLat[] = points.length ? [points[0]] : []
  for (let i = 1; i < points.length; i += 1) {
    const [aLng, aLat] = points[i - 1], [bLng, bLat] = points[i]
    const pieces = Math.max(1, Math.ceil(metresBetween(points[i - 1], points[i]) / STEP_M))
    for (let k = 1; k <= pieces; k += 1) places.push([aLng + ((bLng - aLng) * k) / pieces, aLat + ((bLat - aLat) * k) / pieces])
  }
  return places
}

/**
 * How far around the turning point between two legs their corridors overlap by themselves
 * (art. 2.10.3(d) and its figure): to the farthest crossing of their borders. It grows with the
 * turn, without an end for one of 180°, and a course flown back along itself would be exempt
 * as a whole. So never beyond half of the shorter leg; that is our reading, not in the rules.
 */
export function exemptRadiusM(before: readonly LngLat[], after: readonly LngLat[]): number {
  const halfTurn = (turnBetween(before, after) / 2) * rad
  const crossing = LAA.twiceWithinM / Math.max(Math.cos(halfTurn), 1e-9)
  const half = Math.min(distanceM(before), distanceM(after)) / 2
  return Math.min(crossing, Math.max(half, LAA.twiceWithinM))
}

/** A place of one of the legs; `exempt*` say that it lies in the circle around the end of its leg or its beginning. */
interface Place { readonly leg: number; readonly at: LngLat; readonly exemptBefore: boolean; readonly exemptAfter: boolean }

/** The places of all legs, each with the circles around the turning points it lies in. */
function placesOf(legs: readonly TwiceLeg[]): Place[] {
  const radii = legs.slice(1).map(({ points }, i) => (points.length > 1 && legs[i].points.length > 1 ? exemptRadiusM(legs[i].points, points) : 0))
  /** Whether a place is in the circle around the turning point leg `i` begins in. */
  const inCircle = (at: LngLat, i: number) => i > 0 && i < legs.length && metresBetween(at, legs[i].points[0]) <= radii[i - 1]
  return legs.flatMap(({ points }, leg) => placesAlong(points).map((at) => ({ leg, at, exemptBefore: inCircle(at, leg), exemptAfter: inCircle(at, leg + 1) })))
}

/**
 * The closest places of every two legs nearer to each other than the corridor allows, by
 * "leg of the first, leg of the second". All legs go through one grid at once: comparing them
 * pair by pair took seconds on a long course.
 */
function closestPlaces(legs: readonly TwiceLeg[]): Map<string, { at: LngLat; apartM: number }> {
  const places = placesOf(legs), found = new Map<string, { at: LngLat; apartM: number }>()
  if (!places.length) return found
  // Cells a little larger than the distance looked for, because they narrow towards the pole.
  const size = (LAA.twiceWithinM * 1.1) / METRES_PER_DEGREE, width = size / Math.cos(places[0].at[1] * rad)
  const cells = new Map<number, Place[]>()
  // Rows first; no course is a million cells wide.
  const keyOf = (x: number, y: number) => y * 2_000_000 + x
  for (const place of places) {
    const x = Math.floor(place.at[0] / width), y = Math.floor(place.at[1] / size)
    for (let cy = y - 1; cy <= y + 1; cy += 1) {
      for (let cx = x - 1; cx <= x + 1; cx += 1) {
        // Only places of earlier legs are of interest; those of this one are there, too.
        for (const other of cells.get(keyOf(cx, cy)) ?? []) {
          if (other.leg === place.leg) break
          const isAdjacent = other.leg === place.leg - 1
          if (isAdjacent && (other.exemptAfter || place.exemptBefore)) continue
          const apartM = metresBetween(place.at, other.at), key = `${other.leg} ${place.leg}`
          if (asMeasured(apartM) < LAA.twiceWithinM && apartM < (found.get(key)?.apartM ?? Infinity)) found.set(key, { at: place.at, apartM })
        }
      }
    }
    const key = keyOf(x, y), cell = cells.get(key)
    if (cell) cell.push(place)
    else cells.set(key, [place])
  }
  return found
}

/**
 * Every pair of legs of which one enters the corridor of the other, in the order of flight,
 * and every leg that comes back to itself. Two legs that follow each other are compared
 * outside the circle around their common point (`exemptRadiusM`).
 */
export function flownTwice(legs: readonly TwiceLeg[]): FlownTwice[] {
  const closest = closestPlaces(legs)
  return legs.flatMap((leg, i): FlownTwice[] => {
    const loop = leg.followsFeature || leg.points.length < 3 ? null : comesBackAt(leg.points, LAA.twiceWithinM, LOOP_M)
    const itself: FlownTwice[] = loop ? [{ legs: [i, i], at: loop, apartM: null, alongFeatures: false }] : []
    return [...itself, ...legs.slice(i + 1).flatMap((other, k): FlownTwice[] => {
      const j = i + 1 + k, near = closest.get(`${i} ${j}`)
      return near ? [{ legs: [i, j], ...near, alongFeatures: !!leg.followsFeature && !!other.followsFeature }] : []
    })]
  })
}
