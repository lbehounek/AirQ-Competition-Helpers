import { courseWarningText, type CourseWarning } from '@airq/shared-route-core'
import type { ShellLocale } from '@airq/shared-shell/texts'
import { countedText } from '../utils/wording'

type Translate = (key: string, params?: Record<string, string | number>) => string
type NoGateLine = Extract<CourseWarning, { key: 'noGateLine' }>

const isNoGateLine = (warning: CourseWarning): warning is NoGateLine => warning.key === 'noGateLine'

/** One sentence for all the warnings. */
export function warningsSummary(t: Translate, locale: ShellLocale, warnings: readonly CourseWarning[]): string {
  if (warnings.every(isNoGateLine)) return countedText(t, locale, 'courseWarnings.noGates', warnings.length)
  if (warnings.length === 1) return warningText(t, locale, warnings[0])
  return countedText(t, locale, 'courseWarnings.check', warningLines(t, locale, warnings).length)
}

/** A warning in words, with the decimal mark of the language: the numbers come as they were computed. */
function warningText(t: Translate, locale: ShellLocale, warning: CourseWarning): string {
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
export function warningLines(t: Translate, locale: ShellLocale, warnings: readonly CourseWarning[]): string[] {
  const noGates = warnings.filter(isNoGateLine)
  // Both sides of a corridor can say the same.
  const lines = (some: readonly CourseWarning[]) => [...new Set(some.map((warning) => warningText(t, locale, warning)))]
  if (noGates.length < 2) return lines(warnings)
  const together = t('courseWarnings.noGateLines', { names: noGates.map(({ name }) => name).join(', '), limit: noGates[0].limit })
  return [together, ...lines(warnings.filter((warning) => !isNoGateLine(warning)))]
}
