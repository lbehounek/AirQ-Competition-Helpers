import { courseWarningText, type CourseWarning } from '@airq/shared-route-core'
import type { ShellLocale } from '@airq/shared-shell/texts'
import { countedText } from '../utils/wording'

type Translate = (key: string, params?: Record<string, string | number>) => string
type NoGateLine = Extract<CourseWarning, { key: 'noGateLine' }>

const isNoGateLine = (warning: CourseWarning): warning is NoGateLine => warning.key === 'noGateLine'

/** One sentence for all the warnings. */
export function warningsSummary(t: Translate, locale: ShellLocale, warnings: readonly CourseWarning[], pointName: PointName = asStored): string {
  if (warnings.every(isNoGateLine)) return countedText(t, locale, 'courseWarnings.noGates', warnings.length)
  if (warnings.length === 1) return warningText(t, locale, warnings[0], pointName)
  return countedText(t, locale, 'courseWarnings.check', warningLines(t, locale, warnings, pointName).length)
}

/** Shows a stored name of a point as the competition reads it; see `DisciplineWords.pointName`. */
export type PointName = (stored: string) => string
const asStored: PointName = (stored) => stored

/** The fields of a warning that hold the name of one point. */
const NAME_FIELDS = ['from', 'to', 'name']

/**
 * The warning with the names of its points as the competition reads them (VBT, OB 2 for the
 * ultralights in Czech). `names` is a list the builder has joined with commas.
 */
function withShownNames(warning: CourseWarning, pointName: PointName): CourseWarning {
  if (pointName === asStored) return warning
  const shown = Object.entries(warning).map(([field, value]) => {
    if (typeof value !== 'string') return [field, value]
    if (NAME_FIELDS.includes(field)) return [field, pointName(value)]
    return [field, field === 'names' ? value.split(', ').map(pointName).join(', ') : value]
  })
  // The sentence for a course without points names the start itself.
  const key = warning.key === 'noPoints' && pointName('SP') !== 'SP' ? 'noPointsUl' : warning.key
  return { ...Object.fromEntries(shown), key } as CourseWarning
}

/** A warning in words, with the decimal mark of the language: the numbers come as they were computed. */
function warningText(t: Translate, locale: ShellLocale, stored: CourseWarning, pointName: PointName): string {
  const warning = withShownNames(stored, pointName)
  if (locale !== 'cz') return courseWarningText(t, warning)
  // A name of a point can have a dot, too, and `error` is a message of the program.
  const withCommas = Object.entries(warning).map(([field, value]) =>
    [field, ['gate', 'leg', 'moved', 'length', 'total'].includes(field) ? String(value).replace(/(\d)\.(\d)/g, '$1,$2') : value])
  return courseWarningText(t, Object.fromEntries(withCommas) as CourseWarning)
}

/**
 * The warnings in full. A file without gates has the same warning for every point, and the
 * long sentence was there once for each of them (2026-12-31).
 */
export function warningLines(t: Translate, locale: ShellLocale, warnings: readonly CourseWarning[], pointName: PointName = asStored): string[] {
  const noGates = warnings.filter(isNoGateLine)
  // Both sides of a corridor can say the same.
  const lines = (some: readonly CourseWarning[]) => [...new Set(some.map((warning) => warningText(t, locale, warning, pointName)))]
  if (noGates.length < 2) return lines(warnings)
  const together = t('courseWarnings.noGateLines', { names: noGates.map(({ name }) => pointName(name)).join(', '), limit: noGates[0].limit })
  return [together, ...lines(warnings.filter((warning) => !isNoGateLine(warning)))]
}
