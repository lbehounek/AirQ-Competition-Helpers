import type { CourseDrawing, DrawnPoint } from './types.ts'

/**
 * The name of a turning point: `TP` or `CP`, a separator, the number, and the rest ("CP 1 A").
 * The same names as `findNamedPoints` of shared-route-core reads; fromCourse.test.ts compares them.
 */
const NUMBERED = /^((?:TP|CP)[\s\-_]?)(\d+)(\b.*)$/is

/** The number of a point nobody numbered before. */
const FIRST_STYLE = 'TP '

/** Whether a point of this name belongs to the course: the start, the finish or a turning point. */
export const isCoursePointName = (name: string): boolean => name === 'SP' || name === 'FP' || NUMBERED.test(name)

/**
 * The names of all points in their order. Without names of their own the first is SP, the
 * last FP and the others TP 1, TP 2 and so on; a single point is the start.
 */
export function pointNames({ points }: Pick<CourseDrawing, 'points'>): string[] {
  return points.map(({ name }, i) => name ?? (i === 0 ? 'SP' : i === points.length - 1 ? 'FP' : `TP ${i}`))
}

const parse = (name: string) => {
  const [, prefix, digits, rest] = NUMBERED.exec(name) ?? []
  return digits === undefined ? null : { prefix, digits, number: Number(digits), rest }
}
const numbered = (names: readonly string[]) => names.flatMap((name) => parse(name) ?? [])

/**
 * How numbers are written: with zeros in front only where the course already does it. The
 * whole list decides, because "TP 10" alone does not say whether 9 is "TP 9" or "TP 09".
 */
function digitsOf(names: readonly string[]): (number: number) => string {
  const width = Math.max(0, ...numbered(names).filter(({ digits }) => /^0\d/.test(digits)).map(({ digits }) => digits.length))
  return (number) => String(number).padStart(width, '0')
}

/** Names from `start` on with their number changed by one; everything else in them stays. */
function shifted(names: readonly string[], start: number, by: 1 | -1, digits: (number: number) => string): string[] {
  return names.map((name, i) => {
    const point = i < start ? null : parse(name)
    return point ? `${point.prefix}${digits(point.number + by)}${point.rest}` : name
  })
}

/**
 * The names after a turning point came in before `names[index]`: its own number is the next
 * after the point before it, and every later number grows by one. Gaps stay as they were.
 * Between "CP 1 A" and "CP 1 B" that gives CP 1 A, CP 2, CP 2 B. The numbers never fall,
 * which matters: the computation of a course sorts the turning points by them.
 */
function namesWithTurningPoint(names: readonly string[], index: number): string[] {
  const digits = digitsOf(names)
  const before = numbered(names.slice(0, index)).at(-1), after = numbered(names.slice(index))[0]
  const number = before ? before.number + 1 : (after?.number ?? 1)
  const later = shifted(names, index, 1, digits)
  return [...later.slice(0, index), `${(before ?? after)?.prefix ?? FIRST_STYLE}${digits(number)}`, ...later.slice(index)]
}

/** The names after `names[index]` left; the opposite of `namesWithTurningPoint`. */
function namesWithoutTurningPoint(names: readonly string[], index: number): string[] {
  const rest = names.filter((_, i) => i !== index)
  const gone = parse(names[index])
  const before = numbered(names.slice(0, index)).at(-1), after = numbered(names.slice(index + 1))[0]
  if (!gone || !after) return rest
  // "CP 1 A" or "CP 1 B" left: the other one still holds the number.
  if (before?.number === gone.number) return rest
  if (after.number === gone.number && (gone.rest.trim() || gone.number - 1 < Math.max(before?.number ?? 0, 1))) return rest
  return shifted(rest, index, -1, digitsOf(names))
}

/** Points with other names, the same object where the name did not change. */
const renamed = (points: readonly DrawnPoint[], names: readonly string[]): DrawnPoint[] =>
  points.map((point, i) => (point.name === names[i] ? point : { ...point, name: names[i] }))

const hasOwnNames = (points: readonly DrawnPoint[]) => points.some(({ name }) => name !== undefined)

/**
 * The points with a new one before `points[index]`, or behind the last. In a course with
 * names of its own the new first point takes over SP and the new last one FP, and the one
 * that held it becomes a turning point.
 */
export function pointsWith(points: readonly DrawnPoint[], index: number, point: DrawnPoint): DrawnPoint[] {
  const all = [...points.slice(0, index), point, ...points.slice(index)]
  if (!hasOwnNames(points)) return all
  const names = pointNames({ points }), last = names.length - 1
  if (last === 0) return renamed(all, ['SP', 'FP'])
  if (index === 0 && names[0] === 'SP') {
    // As if a turning point had come in behind the start, then the two change places.
    return renamed(all, namesWithTurningPoint(names, 1))
  }
  if (index === points.length && names[last] === 'FP') return renamed(all, namesWithTurningPoint(names, last))
  return renamed(all, namesWithTurningPoint(names, index))
}

/** The points without `points[index]`, the opposite of `pointsWith`: SP and FP pass to a neighbour. */
export function pointsWithout(points: readonly DrawnPoint[], index: number): DrawnPoint[] {
  const all = points.filter((_, i) => i !== index)
  if (!hasOwnNames(points) || !all.length) return all
  const names = pointNames({ points }), last = names.length - 1
  // The point next to it leaves the list of names, because it takes over the freed one.
  if (index === 0 && names[0] === 'SP') return renamed(all, namesWithoutTurningPoint(names, 1))
  if (index === last && names[last] === 'FP' && last > 1) return renamed(all, namesWithoutTurningPoint(names, last - 1))
  return renamed(all, namesWithoutTurningPoint(names, index))
}

/** What happened to the points between two drawings of one course; see `nameMap`. */
export interface NameMap {
  /** In both drawings, with another name. */
  readonly renamed: readonly { readonly id: string; readonly from: string; readonly to: string }[]
  /** Only in the later one, with its name there. */
  readonly added: readonly { readonly id: string; readonly name: string }[]
  /** Only in the earlier one, with its name there. */
  readonly removed: readonly { readonly id: string; readonly name: string }[]
}

/**
 * How the names of `before` turn into those of `after`, by the ids of the points and in the
 * order of flight. One name can be on both sides: after an insertion before "TP 5" that name
 * belongs to the new point and the old one is "TP 6". So photos have to be renamed all at
 * once. Drawings of two unrelated courses share no id: everything was removed and added.
 */
export function nameMap(before: CourseDrawing, after: CourseDrawing): NameMap {
  const list = (drawing: CourseDrawing) => {
    const names = pointNames(drawing)
    return drawing.points.map(({ id }, i) => ({ id, name: names[i] }))
  }
  const old = list(before), now = list(after)
  const nameNow = new Map(now.map(({ id, name }) => [id, name])), wasThere = new Set(old.map(({ id }) => id))
  return {
    renamed: old.flatMap(({ id, name: from }) => {
      const to = nameNow.get(id)
      return to === undefined || to === from ? [] : [{ id, from, to }]
    }),
    added: now.filter(({ id }) => !wasThere.has(id)),
    removed: old.filter(({ id }) => !nameNow.has(id)),
  }
}
