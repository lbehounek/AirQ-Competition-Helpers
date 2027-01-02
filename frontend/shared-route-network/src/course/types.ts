import type { Discipline } from '@airq/shared-discipline'
import type { Layer } from '../classes.ts'
import type { CourseRules } from '../courseRules.ts'
import type { LngLat } from '../network.ts'

/** Something the search can follow: one layer of the map data, or a combination of them. */
export type Followed = Layer | 'mix'

/** What a leg goes along. `own` is a track taken over from a file, which no search can find again. */
export type Along = 'straight' | Followed | 'own'

/** A line of a leg. Two places at least, so nobody has to ask whether there is a first or a last one. */
export type Line = readonly [LngLat, LngLat, ...LngLat[]]

/**
 * A leg whose way is known. Only such legs can become a course.
 *
 * `chosen`, here and in `OpenLeg`: the user decided about this leg, so nothing that suggests
 * ways may replace it (`isKept` in edit.ts). It is there only when it is true, also in what
 * is stored.
 */
export type DoneLeg =
  | { readonly along: 'straight' | Followed; readonly state: 'done'; readonly scenic: boolean; readonly line: Line; readonly chosen?: true }
  /** `source` is the credit the file gave for this leg; it has to be printed with it again. */
  | { readonly along: 'own'; readonly state: 'done'; readonly scenic: boolean; readonly line: Line; readonly source?: string; readonly chosen?: true }

/**
 * A leg without a way. Its line is the straight one, so that there is something to draw.
 * - `searching` nobody has answered yet, also after the page was closed in the meantime
 * - `noData`    the map data could not be read; asking again may help
 * - `lost`      nothing leads there, or the file has no track for it; the user has to decide
 */
export type OpenLeg =
  | { readonly along: Followed; readonly state: 'searching' | 'noData'; readonly scenic: boolean; readonly line: Line; readonly chosen?: true }
  | { readonly along: Followed | 'own'; readonly state: 'lost'; readonly scenic: false; readonly line: Line; readonly chosen?: true }

/**
 * The way from one point to the next. `scenic` means that it gets no corridor. The line
 * begins and ends exactly in its two points, in every state.
 */
export type DrawnLeg = DoneLeg | OpenLeg

/**
 * A point of the course. The id stays the same through every edit and is what the split
 * into sets and the comparison of two drawings hold on to. `name` is there only in a course
 * from a file, and then on every point; without it the names follow from the order (names.ts).
 */
export interface DrawnPoint { readonly id: string; readonly at: LngLat; readonly name?: string }

/** The rules a drawing is checked against: the published ones of a discipline, or own numbers. */
export type ChosenRules =
  | { readonly kind: 'fai'; readonly discipline: Discipline }
  | { readonly kind: 'own'; readonly limits: CourseRules }

/** A drawn course as it is stored. Never changed in place: every edit gives a new one (edit.ts). */
export interface CourseDrawing {
  readonly version: 1
  /** `courseChecksum` of the course this drawing belongs to; null before it was first applied. */
  readonly course: string | null
  /** In the order of flight. */
  readonly points: readonly DrawnPoint[]
  /** One fewer than the points, none for no point; leg `i` goes from point `i` to point `i + 1`. */
  readonly legs: readonly DrawnLeg[]
  /** null: the course is not checked. */
  readonly rules: ChosenRules | null
  /** The version of the map data its ways were last found in. */
  readonly dataVersion: string | null
  /**
   * The id of the saved variant this drawing was made of or last saved into. It goes with the
   * drawing through every edit, into the draft and into the course in use, so "Uložit" never has
   * to guess where the drawing belongs. Missing when nobody knows: a drawing of an older version,
   * or a course that was never saved as a variant. A saved variant itself has none.
   */
  readonly variant?: string
}

/** A drawing that can become a course; made only by `settled` (ready.ts). */
export type SettledDrawing = CourseDrawing & { readonly legs: readonly DoneLeg[] }

/** A drawing without any point, for a course drawn from scratch. */
export const EMPTY_DRAWING: CourseDrawing = { version: 1, course: null, points: [], legs: [], rules: null, dataVersion: null }
