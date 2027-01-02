import type { LngLat } from '@airq/shared-route-network'
import type { SheetFindings } from './onSheet'
import type { SheetTexts } from './texts'

/** What of a course does not lie well on the sheet, with the names and the lines of its legs. */
export type CourseFindings = SheetFindings & { legNames: readonly string[]; legLines: readonly (readonly LngLat[])[] }

/** The sentences about a course on the sheet, the worst first. */
export function findingTexts(findings: CourseFindings, { counted }: SheetTexts) {
  const { outside, inMargin, legsOutside, legNames } = findings
  return [
    ...(outside.length ? [{ severity: 'error' as const, text: counted('found.outside', outside.map(({ name }) => name)), places: outside.map(({ at }) => at) }] : []),
    ...(legsOutside.length ? [{ severity: 'error' as const, text: counted('found.legs', legsOutside.map((leg) => legNames[leg])), places: findings.legLines.flatMap((line, i) => (legsOutside.includes(i) ? line : [])) }] : []),
    ...(inMargin.length ? [{ severity: 'warning' as const, text: counted('found.margin', inMargin.map(({ name }) => name)), places: inMargin.map(({ at }) => at) }] : []),
  ]
}
