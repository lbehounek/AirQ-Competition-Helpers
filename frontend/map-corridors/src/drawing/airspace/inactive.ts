import type { DrawingTexts } from '../texts'

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC']
const DAYS = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
/** The one form in which the data say it: "LKTSA24 LITOVEL (INACTIVE 01 JUL TO 31 AUG)". */
const INACTIVE = /^(.*\S)\s*\(INACTIVE (\d{2}) ([A-Z]{3}) TO (\d{2}) ([A-Z]{3})\)$/

/** A day of any year; null when there is no such day. */
function dayOf(day: string, month: string): { day: number; month: number } | null {
  const at = MONTHS.indexOf(month), number = Number(day)
  return at >= 0 && number >= 1 && number <= DAYS[at] ? { day: number, month: at + 1 } : null
}

/**
 * The name of an area for people: "(INACTIVE 01 JUL TO 31 AUG)" in the language of the app
 * and with its dates. Anything else than exactly that is left as it is: a name nobody
 * understands is better than a wrong day on which somebody flies in.
 */
export function readableName(name: string, { t, yearDay }: Pick<DrawingTexts, 't' | 'yearDay'>): string {
  const [, area, day1, month1, day2, month2] = INACTIVE.exec(name) ?? []
  const from = area && dayOf(day1, month1), to = area && dayOf(day2, month2)
  return from && to ? `${area} (${t('airspace.inactive', { from: yearDay(from), to: yearDay(to) })})` : name
}
