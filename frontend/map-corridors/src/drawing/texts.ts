import { useMemo } from 'react'
import { formatLength, shownPointName, unitsOf, type Discipline } from '@airq/shared-discipline'
import { METRES_PER_NM } from '@airq/shared-route-network'
import type { ShellLocale } from '@airq/shared-shell/texts'
import { useIsTouch } from '../components/useIsTouch'
import { useCompetitionKind } from '../contexts/competitionKind'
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

/**
 * Texts, lengths and days in the language of the app and the units of the discipline. FAI
 * disciplines read lengths in kilometres and nautical miles, to one decimal place.
 * Ultralights read kilometres alone, to two (LAA art. 2.8.2(a)).
 */
export interface DrawingTexts {
  /** Every text may use `{{SP}}` and `{{FP}}` for the start and the finish as the discipline calls them. */
  t: (key: TextKey, params?: Record<string, string | number>) => string
  /** "1 úsek", "3 úseky", "5 úseků". */
  count: (what: Counted, count: number) => string
  /** A number with one decimal place at most. */
  number: (value: number) => string
  km: (metres: number) => string
  /** A length in every unit the discipline reads it in: "12,3 km" and "6,6 NM", or "12,34 km" alone. */
  lengths: (metres: number) => readonly string[]
  /** All of them in one line: "12,3 km · 6,6 NM". */
  length: (metres: number) => string
  /** A length or a limit kept in nautical miles (`legMinNm`) as the discipline reads it: "4,9 NM" and "5", or "4,62 km" and "5 km". */
  fromNm: (miles: number) => string
  limitFromNm: (miles: number) => string
  /** The same two for the rules of LAA, which are in metres and read in kilometres whatever the discipline is. */
  exactKm: (metres: number) => string
  limitKm: (metres: number) => string
  /** The shortest difference of lengths worth telling: a smaller one would be read as none. */
  leastM: number
  /** The stored name of a point as the discipline calls it: "TP 4" is "OB 4" to a Czech in a competition of ultralights. */
  pointName: (stored: string) => string
  /** How far a point is from something: whole metres, and kilometres from one on. */
  away: (metres: number) => string
  /** A difference of lengths, always with its sign. */
  addedKm: (metres: number) => string
  /** A day of any year: "1. 7.", "1 Jul". */
  yearDay: (day: { day: number; month: number }) => string
  /** A day of the data ("2026-12-30") as people write it. */
  day: (iso: string) => string
  /** When something was done, by the clock of this computer: "14:02", and with the day when that was not today. */
  moment: (iso: string) => string
}

/** The texts of the drawing; the same object until the language, the discipline or the way of pointing changes. */
export function useTexts(): DrawingTexts {
  const { locale } = useI18n(), isTouch = useIsTouch(), { discipline } = useCompetitionKind()
  return useMemo(() => textsFor(locale, isTouch, discipline), [locale, isTouch, discipline])
}

/** The texts of the drawing for a language, for a finger or a mouse, and for a discipline. */
export function textsFor(locale: ShellLocale, isTouch: boolean, discipline: Discipline = 'rally'): DrawingTexts {
  // Written out, because the languages of the app are `cz` and `en`, not codes of a country.
  const dictionary: Record<TextKey, string> = drawingLocales[locale], language = locale === 'cz' ? 'cs-CZ' : 'en-GB'
  const number = (value: number) => value.toLocaleString(language, { maximumFractionDigits: 1 })
  // "6,0" and not "6": the lengths stand under one another, and "6 km" beside "10,1 km" looks rounded.
  const oneDecimal = (value: number) => value.toLocaleString(language, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
  const isMetric = unitsOf(discipline).length === 'km'
  const pointName = (stored: string) => shownPointName(stored, discipline, locale === 'cz' ? 'cs' : 'en')
  const ends = { SP: pointName('SP'), FP: pointName('FP') }
  const t: DrawingTexts['t'] = (key, params = {}) => dictionary[isTouch ? forFinger(key) : key].replace(/\{\{(\w+)\}\}/g, (_, name: string) => String({ ...ends, ...params }[name] ?? ''))
  const plural = new Intl.PluralRules(language)
  const exactKm = (metres: number) => formatLength(metres, 'km', language)
  // A no-break space, so that a unit never begins a line.
  const km = (metres: number) => (isMetric ? exactKm(metres) : `${oneDecimal(metres / 1000)}\u00A0km`)
  const limitKm = (metres: number) => `${(metres / 1000).toLocaleString(language, { maximumFractionDigits: 2 })}\u00A0km`
  const lengths = (metres: number) => (isMetric ? [km(metres)] : [km(metres), `${oneDecimal(metres / METRES_PER_NM)}\u00A0NM`])
  return {
    t,
    count: (what, count) => {
      const form = plural.select(count)
      // Whole numbers have no other forms in either language.
      return t(`count.${what}.${form === 'one' || form === 'few' ? form : 'other'}`, { count })
    },
    number,
    km, lengths, exactKm, limitKm, pointName,
    length: (metres) => lengths(metres).join(' · '),
    fromNm: (miles) => (isMetric ? exactKm(miles * METRES_PER_NM) : `${oneDecimal(miles)} NM`),
    limitFromNm: (miles) => (isMetric ? limitKm(miles * METRES_PER_NM) : number(miles)),
    leastM: isMetric ? 5 : 50,
    away: (metres) => (metres < 999.5 ? `${Math.round(metres)}\u00A0m` : km(metres)),
    addedKm: (metres) => `${metres < 0 ? '\u2212' : '+'}${km(Math.abs(metres))}`,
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
