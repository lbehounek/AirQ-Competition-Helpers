import { useMemo } from 'react'
import { METRES_PER_NM } from '@airq/shared-route-network'
import type { ShellLocale } from '@airq/shared-shell/texts'
import { useIsTouch } from '../components/useIsTouch'
import { useI18n } from '../contexts/I18nContext'
import cs from './locales/cs.json'
import en from './locales/en.json'

/** The dictionaries of the drawing. Not among those of the app, so that they come only with the drawing. */
export const drawingLocales = { cz: cs, en }

export type TextKey = keyof typeof cs

/** `list.nextPoint` may have a twin `list.nextPoint.touch` for a finger, which taps and does not click. */
const forFinger = (key: TextKey): TextKey => (`${key}.touch` in cs ? `${key}.touch` as TextKey : key)

/** The dictionary has these words in the forms that go with numbers: `count.legs.one`, `.few` and `.other`. */
export type Counted = 'legs' | 'areas' | 'off' | 'breaches'

/** Texts, lengths and days in the language of the app. */
export interface DrawingTexts {
  t: (key: TextKey, params?: Record<string, string | number>) => string
  /** "1 úsek", "3 úseky", "5 úseků". */
  count: (what: Counted, count: number) => string
  /** A number with one decimal place at most. */
  number: (value: number) => string
  /** Nautical miles without the unit, with one decimal place always, as all lengths have. */
  miles: (value: number) => string
  km: (metres: number) => string
  /** How far a point is from something: whole metres, and kilometres from one on. */
  away: (metres: number) => string
  /** A difference of lengths, always with its sign. */
  addedKm: (metres: number) => string
  nm: (metres: number) => string
  /** A day of any year: "1. 7.", "1 Jul". */
  yearDay: (day: { day: number; month: number }) => string
  /** A day of the data ("2026-12-30") as people write it. */
  day: (iso: string) => string
  /** When something was done, by the clock of this computer: "14:02", and with the day when that was not today. */
  moment: (iso: string) => string
}

/** The texts of the drawing; the same object until the language or the way of pointing changes. */
export function useTexts(): DrawingTexts {
  const { locale } = useI18n(), isTouch = useIsTouch()
  return useMemo(() => textsFor(locale, isTouch), [locale, isTouch])
}

/** The texts of the drawing for a language, and for a finger or a mouse. */
export function textsFor(locale: ShellLocale, isTouch: boolean): DrawingTexts {
  // Written out, because the languages of the app are `cz` and `en`, not codes of a country.
  const dictionary: Record<TextKey, string> = drawingLocales[locale], language = locale === 'cz' ? 'cs-CZ' : 'en-GB'
  const number = (value: number) => value.toLocaleString(language, { maximumFractionDigits: 1 })
  // "6,0" and not "6": the lengths stand under one another, and "6 km" beside "10,1 km" looks rounded.
  const length = (value: number) => value.toLocaleString(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const t: DrawingTexts['t'] = (key, params = {}) => dictionary[isTouch ? forFinger(key) : key].replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name] ?? ''))
  const plural = new Intl.PluralRules(language)
  const km = (metres: number) => `${length(metres / 1000)}\u00A0km`
  return {
    t,
    count: (what, count) => {
      const form = plural.select(count)
      // Whole numbers have no other forms in either language.
      return t(`count.${what}.${form === 'one' || form === 'few' ? form : 'other'}`, { count })
    },
    number,
    miles: length,
    // A no-break space, so that a unit never begins a line.
    km,
    away: (metres) => (metres < 999.5 ? `${Math.round(metres)}\u00A0m` : km(metres)),
    addedKm: (metres) => `${metres < 0 ? '\u2212' : '+'}${length(Math.abs(metres) / 1000)}\u00A0km`,
    nm: (metres) => `${length(metres / METRES_PER_NM)}\u00A0NM`,
    // In a leap year, or there would be no 29 February.
    yearDay: ({ day, month }) => new Date(Date.UTC(2024, month - 1, day)).toLocaleDateString(language, { timeZone: 'UTC', day: 'numeric', month: locale === 'cz' ? 'numeric' : 'short' }),
    // As UTC, or a computer west of Greenwich would show the day before.
    day: (iso) => new Date(iso).toLocaleDateString(language, { timeZone: 'UTC' }),
    moment: (iso) => {
      const then = new Date(iso), time = then.toLocaleTimeString(language, { hour: '2-digit', minute: '2-digit' })
      return then.toDateString() === new Date().toDateString() ? time : `${then.toLocaleDateString(language, { day: 'numeric', month: 'numeric', year: 'numeric' })} ${time}`
    },
  }
}
