import type { ShellLocale } from '@airq/shared-shell/texts'

type Translate = (key: string, params?: Record<string, string | number>) => string

/** The text under `key` in the form for `count`: Czech has one for 1, one for 2 to 4, and one for the rest. */
export function countedText(t: Translate, locale: ShellLocale, key: string, count: number): string {
  return t(`${key}.${new Intl.PluralRules(locale === 'cz' ? 'cs' : 'en').select(count)}`, { count })
}

/** The language of numbers and dates. */
const tagOf = (locale: ShellLocale): string => (locale === 'cz' ? 'cs-CZ' : 'en-GB')

/** A number as people write it: 2,51 in Czech, 2.51 in English. */
export const decimal = (value: number, locale: ShellLocale, digits: number): string =>
  value.toLocaleString(tagOf(locale), { minimumFractionDigits: digits, maximumFractionDigits: digits })

/** The day and the time a photo was taken; what cannot be read stays as it was written. */
export function photoTime(timestamp: string, locale: ShellLocale): string {
  const taken = new Date(timestamp)
  return Number.isNaN(taken.getTime()) ? timestamp : taken.toLocaleString(tagOf(locale), { dateStyle: 'medium', timeStyle: 'short' })
}
