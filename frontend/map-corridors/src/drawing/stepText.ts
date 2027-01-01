import type { StepName } from './drawingStore'
import type { DrawingTexts, TextKey } from './texts'
import type { Along } from '@airq/shared-route-network'

/** What a step did, in words that fit after "Zpět:", "Znovu:" and "Vráceno:". */
export function stepText({ what, params }: StepName, { t }: DrawingTexts): string {
  if (what === 'way') {
    const along = params!.along as Along
    return along === 'straight' || along === 'own' ? t(`step.way.${along}`, params) : t('step.way', { ...params, of: t(`line.of.${along}`) })
  }
  if (what === 'onto' || what === 'ontoBoth') return t(`step.${what}`, { ...params, onto: t(`line.onto.${params!.onto as Exclude<Along, 'straight' | 'own'>}`) })
  return t(`step.${what}` satisfies TextKey, params)
}
