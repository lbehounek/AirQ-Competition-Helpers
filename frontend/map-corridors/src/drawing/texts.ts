import { useMemo } from 'react'
import { METRES_PER_NM } from '@airq/shared-route-network'
import { useI18n } from '../contexts/I18nContext'
import cs from './locales/cs.json'
import en from './locales/en.json'

/** The dictionaries of the drawing. Not among those of the app, so that they come only with the drawing. */
export const drawingLocales = { cz: cs, en }

export type TextKey = keyof typeof cs

/** Texts, lengths and days in the language of the app. */
export interface DrawingTexts {
  t: (key: TextKey, params?: Record<string, string | number>) => string
  /** A number with one decimal place at most. */
  number: (value: number) => string
  km: (metres: number) => string
  nm: (metres: number) => string
  /** A day of the data ("2026-12-30") as people write it. */
  day: (iso: string) => string
}

/** The texts of the drawing; the same object until the language changes. */
export function useTexts(): DrawingTexts {
  const { locale } = useI18n()
  return useMemo(() => {
    // Written out, because the languages of the app are `cz` and `en`, not codes of a country.
    const dictionary: Record<TextKey, string> = drawingLocales[locale], language = locale === 'cz' ? 'cs-CZ' : 'en-GB'
    const number = (value: number) => value.toLocaleString(language, { maximumFractionDigits: 1 })
    return {
      t: (key, params = {}) => dictionary[key].replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name] ?? '')),
      number,
      // A no-break space, so that a unit never begins a line.
      km: (metres) => `${number(metres / 1000)}\u00A0km`,
      nm: (metres) => `${number(metres / METRES_PER_NM)}\u00A0NM`,
      // As UTC, or a computer west of Greenwich would show the day before.
      day: (iso) => new Date(iso).toLocaleDateString(language, { timeZone: 'UTC' }),
    }
  }, [locale])
}
