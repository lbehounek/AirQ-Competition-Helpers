import type { StepName } from './drawingStore'
import type { DrawingTexts, TextKey } from './texts'
import type { Along } from '@airq/shared-route-network'

/** The params of a step that are names of points; the others say what a way goes along. */
const POINTS: readonly string[] = ['name', 'from', 'to']

/** What a step did, in words that fit after "Zpět:", "Znovu:" and "Vráceno:". */
export function stepText({ what, params: stored = {} }: StepName, { t, pointName }: DrawingTexts): string {
  // A step keeps the stored names of points. A variant has the name its author gave it, be it "SP".
  const params: Record<string, string> = what.startsWith('variant') ? stored
    : Object.fromEntries(Object.entries(stored).map(([key, value]) => [key, POINTS.includes(key) ? pointName(value) : value]))
  if (what === 'way') {
    const along = params.along as Along
    return along === 'straight' || along === 'own' ? t(`step.way.${along}`, params) : t('step.way', { ...params, of: t(`line.of.${along}`) })
  }
  if (what === 'onto' || what === 'ontoBoth') return t(`step.${what}`, { ...params, onto: t(`line.onto.${params.onto as Exclude<Along, 'straight' | 'own'>}`) })
  return t(`step.${what}` satisfies TextKey, params)
}
