import { useMemo } from 'react'
import type { ShellLocale } from '@airq/shared-shell/texts'
import { useI18n } from '../contexts/I18nContext'
import { groundM } from './geometry'
import { MARGIN_UNIT, marginShown } from './marginUnit'
import cs from './locales/cs.json'
import en from './locales/en.json'
import type { MapSheet } from './types'

export type SheetTextKey = keyof typeof cs

/** The texts of the map sheet: apart from those of the drawing, because the print of the photo map needs them without it. */
export interface SheetTexts {
  t: (key: SheetTextKey, params?: Record<string, string | number>) => string
  /** "200 000": a number in groups of three, as scales are written. */
  whole: (value: number) => string
  /** "2,5": one decimal place at most, as the language writes it. */
  decimal: (value: number) => string
  /** "2 NM": a stored margin with its unit, which is named in marginUnit.ts alone. */
  margin: (marginNm: number) => string
  /** "A4 · 1 : 200 000 · 57 × 40 km", the name a sheet has on the map and in messages. */
  labelOf: (sheet: MapSheet) => string
  /** "TP 1, TP 2 a TP 3". */
  listed: (names: readonly string[]) => string
  /** The sentence for one thing or for several: `found.outside.one` or `found.outside.other`. */
  counted: (key: 'found.outside' | 'found.margin' | 'found.legs', names: readonly string[]) => string
  /** "3 čtverce mapy budou rozmazané": so many pictures of the base map are missing, in the number the language wants. */
  squares: (count: number) => string
}

const DICTIONARIES: Record<ShellLocale, Record<SheetTextKey, string>> = { cz: cs, en }

/** The texts for a language. */
export function sheetTextsFor(locale: ShellLocale): SheetTexts {
  const dictionary = DICTIONARIES[locale], language = locale === 'cz' ? 'cs-CZ' : 'en-GB'
  const t: SheetTexts['t'] = (key, params = {}) => dictionary[key].replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name] ?? ''))
  // No-break spaces in both languages: "200,000" would read as a decimal number to a Czech.
  const whole = (value: number) => Math.round(value).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0')
  const listed = (names: readonly string[]) => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${t('and')} ${names.at(-1)}`)
  const plural = new Intl.PluralRules(language)
  const decimal = (value: number) => value.toLocaleString(language, { maximumFractionDigits: 1 })
  return {
    t, whole, listed, decimal,
    margin: (marginNm) => `${decimal(marginShown(marginNm))}\u00A0${MARGIN_UNIT.name}`,
    labelOf: (sheet) => {
      const { width, height } = groundM(sheet)
      return t('label', { paper: sheet.paper.toUpperCase(), scale: whole(sheet.scale), width: Math.round(width / 1000), height: Math.round(height / 1000) })
    },
    squares: (count) => { const form = plural.select(count); return t(`print.squares.${form === 'one' || form === 'few' ? form : 'other'}`, { count }) },
    counted: (key, names) => t(`${key}.${names.length === 1 ? 'one' : 'other'}`, { names: listed(names) }),
  }
}

/** The texts of the map sheet in the language of the app. */
export function useSheetTexts(): SheetTexts {
  const { locale } = useI18n()
  return useMemo(() => sheetTextsFor(locale), [locale])
}
