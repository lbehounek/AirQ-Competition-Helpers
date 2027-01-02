import { METRES_PER, type Discipline } from '@airq/shared-discipline'
import type { LngLat } from './network.ts'
import { distanceM } from './distance.ts'
import { LAA_B } from './laa/limits.ts'

export const METRES_PER_NM = METRES_PER.NM

/** The disciplines of the FAI rules. Ultralights are checked by `laaCourseBreaches`. */
export type FaiDiscipline = Exclude<Discipline, 'ul'>

/** The limits of a course; null is not checked. Lengths in nautical miles, turns in degrees. */
export interface CourseRules {
  legMinNm: number | null
  legMaxNm: number | null
  legsMin: number | null
  legsMax: number | null
  totalMinNm: number | null
  totalMaxNm: number | null
  /** The largest change of track in a turning point. */
  turnMax: number | null
  /** No leg may follow a road, a river or anything else. */
  straightOnly: boolean
}

/**
 * The FAI rules of 2025: rally A 3.1.2, precision A 2.2.3, A 2.2.9 and A 2.2.15. Local rules
 * differ, so this is only what the fields are filled in with. The rally limits of the whole
 * flight are left out: they are measured from take-off to landing, which a course lacks.
 */
export const FAI_RULES: Record<FaiDiscipline, CourseRules> = {
  rally: { legMinNm: 5, legMaxNm: 15, legsMin: 10, legsMax: 16, totalMinNm: null, totalMaxNm: null, turnMax: null, straightOnly: false },
  precision: { legMinNm: null, legMaxNm: null, legsMin: null, legsMax: 8, totalMinNm: 60, totalMaxNm: 100, turnMax: 135, straightOnly: true },
}

/**
 * The numbers somebody starts from who writes rules of their own. For ultralights the limits
 * of class B (LAA art. 2.8.7(f)): class A has none to start from.
 */
export const ownRulesFrom = (discipline: Discipline): CourseRules =>
  discipline !== 'ul' ? FAI_RULES[discipline] : {
    legMinNm: LAA_B.legMinM / METRES_PER_NM, legMaxNm: LAA_B.legMaxM / METRES_PER_NM, legsMin: null, legsMax: LAA_B.otherPointsMax + 1,
    totalMinNm: null, totalMaxNm: LAA_B.totalMaxM / METRES_PER_NM, turnMax: null, straightOnly: false,
  }

/** What is wrong: with leg `at`, in turning point `at` (0 is the start), or with the whole course. */
export type Breach =
  | { rule: 'legMinNm' | 'legMaxNm'; at: number; value: number; limit: number }
  | { rule: 'straightOnly'; at: number }
  | { rule: 'turnMax'; at: number; value: number; limit: number }
  | { rule: 'legsMin' | 'legsMax' | 'totalMinNm' | 'totalMaxNm'; value: number; limit: number }

/** A winding leg has the direction it holds this far from the point, not that of its last bend. */
const DIRECTION_M = 500

/** Up to this much longer than the straight line, a leg is still a straight one. */
const STRAIGHT_DETOUR = 1.001

/** Direction from one place to another in degrees; exact enough over a few hundred metres. */
const bearing = ([aLng, aLat]: LngLat, [bLng, bLat]: LngLat) =>
  (Math.atan2((bLng - aLng) * Math.cos((((aLat + bLat) / 2) * Math.PI) / 180), bLat - aLat) * 180) / Math.PI

/** The place `DIRECTION_M` along a line from its start, or its end when the line is shorter. */
function placeAhead(line: readonly LngLat[]): LngLat {
  let left = DIRECTION_M
  for (let i = 1; i < line.length; i += 1) {
    const length = distanceM([line[i - 1], line[i]])
    if (length >= left) {
      const part = left / length, [aLng, aLat] = line[i - 1], [bLng, bLat] = line[i]
      return [aLng + (bLng - aLng) * part, aLat + (bLat - aLat) * part]
    }
    left -= length
  }
  return line[line.length - 1]
}

/** Change of track between two legs, 0 straight on to 180 back. */
export function turnBetween(before: readonly LngLat[], after: readonly LngLat[]): number {
  const inbound = bearing(placeAhead([...before].reverse()), before[before.length - 1])
  const outbound = bearing(after[0], placeAhead(after))
  return Math.abs(((outbound - inbound + 540) % 360) - 180)
}

/** Everything in which a course does not keep the rules, the legs in their order first. */
export function breaches(legs: ReadonlyArray<{ points: readonly LngLat[]; lengthM: number; detour: number }>, rules: CourseRules): Breach[] {
  const found: Breach[] = []
  legs.forEach(({ points, lengthM, detour }, at) => {
    // By the shape: a dead straight road is a straight leg, too.
    if (rules.straightOnly && detour > STRAIGHT_DETOUR) found.push({ rule: 'straightOnly', at })
    const value = lengthM / METRES_PER_NM
    if (rules.legMinNm !== null && value < rules.legMinNm) found.push({ rule: 'legMinNm', at, value, limit: rules.legMinNm })
    if (rules.legMaxNm !== null && value > rules.legMaxNm) found.push({ rule: 'legMaxNm', at, value, limit: rules.legMaxNm })
    if (rules.turnMax === null || at === 0) return
    const turn = turnBetween(legs[at - 1].points, points)
    if (turn > rules.turnMax) found.push({ rule: 'turnMax', at, value: turn, limit: rules.turnMax })
  })
  const total = legs.reduce((sum, leg) => sum + leg.lengthM, 0) / METRES_PER_NM
  if (rules.legsMin !== null && legs.length < rules.legsMin) found.push({ rule: 'legsMin', value: legs.length, limit: rules.legsMin })
  if (rules.legsMax !== null && legs.length > rules.legsMax) found.push({ rule: 'legsMax', value: legs.length, limit: rules.legsMax })
  if (rules.totalMinNm !== null && total < rules.totalMinNm) found.push({ rule: 'totalMinNm', value: total, limit: rules.totalMinNm })
  if (rules.totalMaxNm !== null && total > rules.totalMaxNm) found.push({ rule: 'totalMaxNm', value: total, limit: rules.totalMaxNm })
  return found
}
