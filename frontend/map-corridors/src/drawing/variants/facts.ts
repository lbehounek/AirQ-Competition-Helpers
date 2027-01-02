// What the list of the variants and their comparison say about a drawing. Pure; the texts are
// in the components.

import { areasOnTheWay, distanceM, measureLeg, pointNames, type Airspace, type CourseDrawing, type LngLat } from '@airq/shared-route-network'
import type { CompetitionKind } from '../../contexts/competitionKind'
import { distinct, textOf } from '../airspace/groups'
import { breachesOf, type CourseBreach } from '../courseCheck'

/** The numbers of one drawing. */
export interface Facts {
  readonly lengthM: number
  readonly legs: number
  /** Every leg has a way; without that the rules cannot be checked. */
  readonly isWhole: boolean
  /** What breaks the rules the drawing has itself. Null when it has none, or they cannot be checked yet. */
  readonly breaches: readonly CourseBreach[] | null
  readonly hasRules: boolean
  /** The airspaces it goes through, each once; null while they are not known. */
  readonly areas: readonly Airspace[] | null
}

export function factsOf(drawing: CourseDrawing, areas: readonly Airspace[] | null, kind: CompetitionKind): Facts {
  const { legs, rules } = drawing
  const isWhole = legs.length > 0 && legs.every(({ state }) => state === 'done')
  return {
    lengthM: legs.reduce((sum, { line }) => sum + measureLeg(line).lengthM, 0), legs: legs.length, isWhole, hasRules: rules !== null,
    breaches: isWhole ? breachesOf(drawing, kind) : null,
    areas: areas && distinct([...new Set(legs.flatMap(({ line }) => areasOnTheWay(line, areas)))]),
  }
}

/** The names of the areas only `mine` goes through. One with other limits is another area, but a name is said once. */
export function onlyIn(mine: readonly Airspace[], other: readonly Airspace[]): string[] {
  const theirs = new Set(other.map(textOf))
  return [...new Set(mine.filter((area) => !theirs.has(textOf(area))).map(({ name }) => name))]
}

/** A leg as it lies on the map, to the last metre, and whether it has a corridor. By places and not by ids, so that two drawings made apart can be compared as well. */
const shapeOf = ({ state, scenic, line }: CourseDrawing['legs'][number]): string =>
  `${state === 'done' ? '' : state} ${scenic} ${line.map(([lng, lat]) => `${lng.toFixed(5)},${lat.toFixed(5)}`).join(' ')}`

/** A run of legs by the names of its first and last point. */
export interface Span { readonly from: string; readonly to: string }

/** The legs of `mine` the other drawing does not have, neighbours joined: TP 2 to FP. */
export function differingLegs(mine: CourseDrawing, other: CourseDrawing): Span[] {
  const theirs = new Set(other.legs.map(shapeOf)), names = pointNames(mine)
  const differs = mine.legs.map((leg) => !theirs.has(shapeOf(leg)))
  return differs.flatMap((isOther, i) => {
    if (!isOther || differs[i - 1]) return []
    const end = differs.indexOf(false, i)
    return [{ from: names[i], to: names[end < 0 ? mine.legs.length : end] }]
  })
}

/** Two points this near are one place on the map, in metres. */
const SAME_PLACE_M = 1

/**
 * The points of a compared drawing that are not where any point of `mine` is, with their names
 * there. `isAbove` says where the name goes: away from the nearest point of `mine`, whose own
 * name would cover it.
 */
export function otherPoints(mine: CourseDrawing, other: CourseDrawing): { name: string; at: LngLat; isAbove: boolean }[] {
  const names = pointNames(other)
  return other.points.flatMap(({ at }, i) => {
    const [near] = mine.points.map((point) => ({ m: distanceM([point.at, at]), lat: point.at[1] })).sort((a, b) => a.m - b.m)
    return near?.m <= SAME_PLACE_M ? [] : [{ name: names[i], at, isAbove: near !== undefined && near.lat < at[1] }]
  })
}

/** So long a name still fits beside a point on the map. */
const SHORT = 12

/** A name for the map: "A" of "A – po silnici", or its beginning. */
export function shortName(name: string): string {
  const first = name.split(/ [–—-] |: /)[0]
  const letters = [...first]
  return letters.length <= SHORT ? first : `${letters.slice(0, SHORT - 1).join('').trimEnd()}…`
}
