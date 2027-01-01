import { useMemo } from 'react'
import { MAX_VARIANTS, MAX_VARIANTS_BYTES, type LostVariants } from '@airq/shared-project-file/variants'
import { useI18n } from '../../contexts/I18nContext'
import type { VariantsChange } from '../../hooks/useCourseVariants'

/** Why a change was refused. */
export type Refusal = Extract<VariantsChange, { ok: false }>['reason']

/** The sentences about the storage of variants, which are among the texts of the app and not of the drawing. */
export function useVariantTexts() {
  const { t } = useI18n()
  return useMemo(() => ({
    suggested: (letter: string) => t('variants.name', { letter }),
    copyWord: t('variants.copy'),
    refused: (reason: Refusal) => t(`variants.refused.${reason}`, { max: reason === 'too-large' ? MAX_VARIANTS_BYTES / 1024 / 1024 : MAX_VARIANTS }),
    status: (status: 'damaged' | 'newer' | 'unavailable') => t(`variants.load.${status}`),
    /** The names of the lost ones; those without a name are said, too. */
    lost: ({ names }: LostVariants) => t('variants.load.lost', { names: names.map((name) => (name ? `„${name}“` : t('variants.load.unnamed'))).join(', ') }),
  }), [t])
}
export type VariantTexts = ReturnType<typeof useVariantTexts>
