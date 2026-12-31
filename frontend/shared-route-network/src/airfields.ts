import type { LngLat } from './network.ts'
import { readAs, type ReadCourseData } from './tileSource.ts'

/**
 * What an airfield is, the best known first. The rules are in scripts/route-network/build_airfields.py.
 * - `airport`     with international flights
 * - `airfield`    another one with an ICAO code
 * - `military`    not open to the public, but a landmark
 * - `ultralight`  a field with a code of the national register only
 * - `strip`       mapped as an airfield, but without any code: private, or for an emergency
 */
export const AIRFIELD_KINDS = ['airport', 'airfield', 'military', 'ultralight', 'strip'] as const
export type AirfieldKind = (typeof AIRFIELD_KINDS)[number]

/** One airfield of `airfields.json`. Closed ones and heliports are not there. */
export interface Airfield {
  /** As OpenStreetMap has it, so some begin with "Letiště" and others do not. */
  name: string
  /** Another name, only when it says something the first does not: a village nearby. */
  also?: string
  /** ICAO (LKTB) or national (LKBOLE). A `strip` has none; no two airfields have the same. */
  code?: string
  kind: AirfieldKind
  /** The middle of its area. */
  at: LngLat
}
/** `data` is the day of the map the list was made from. */
export interface AirfieldsFile { format: number; data: string; attribution: string; airfields: Airfield[] }

const isAirfield = (one: Partial<Airfield> | null): one is Airfield =>
  !!one && typeof one.name === 'string' && one.name !== '' && AIRFIELD_KINDS.includes(one.kind!)
  && [one.also, one.code].every((text) => text === undefined || typeof text === 'string')
  && Array.isArray(one.at) && one.at.length === 2 && Math.abs(one.at[0]) <= 180 && Math.abs(one.at[1]) <= 90

/** The list from the content of its file. Throws for another format, an empty list and an entry that cannot be used. */
export function parseAirfields(content: ArrayBuffer | Uint8Array): AirfieldsFile {
  const file = JSON.parse(new TextDecoder().decode(content)) as Partial<AirfieldsFile> | null
  if (file?.format !== 1) throw new Error(`Unknown format of the airfields: ${file?.format}`)
  if (!Array.isArray(file.airfields) || !file.airfields.length || !file.airfields.every(isAirfield)) throw new Error('The airfields are not usable')
  return file as AirfieldsFile
}

/**
 * The airfields of the map data behind `read`. Rejects with a `CourseDataError`, as every
 * file of the data does. `missing` also when the data were made before 2026-12-31.
 */
export const readAirfields = (read: ReadCourseData): Promise<AirfieldsFile> => readAs(read, 'airfields.json', parseAirfields)

/** Words that say "an airfield" and not which one. Skipped, unless nothing else was typed. */
const GENERIC = new Set(['letiste', 'airfield', 'airstrip', 'airport'])

/** The words of a text, small and without diacritics: "Brno-Medlánky" is brno, medlanky. */
const wordsOf = (text: string): string[] => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
const telling = (words: readonly string[]): readonly string[] => {
  const rest = words.filter((word) => !GENERIC.has(word))
  return rest.length ? rest : words
}

/** How well an airfield fits the words, 0 the best; null when it does not. */
function rankOf({ name, also = '', code = '' }: Airfield, asked: readonly string[]): number | null {
  const text = asked.join(' '), short = code.toLowerCase()
  const names = [name, also].map((one) => telling(wordsOf(one)).join(' '))
  if (text === short) return 0
  if (names.includes(text)) return 1
  if (short.startsWith(text)) return 2
  if (names[0].startsWith(text)) return 3
  if (names[1].startsWith(text)) return 4
  const words = [...wordsOf(name), ...wordsOf(also), short]
  if (asked.every((part) => words.some((word) => word.startsWith(part)))) return 5
  // Inside a word, or a code without the letters of the country: TB for LKTB.
  if (asked.every((part) => short.slice(2).startsWith(part) || names.some((one) => one.includes(part)))) return 6
  return null
}

/**
 * The airfields a person means by `query`, the best first and at most `limit` of them.
 * Diacritics, case and punctuation do not matter. It looks for a code or its beginning and
 * for parts of the name in any order; each word has to be found. Of equally good ones the
 * better known kind comes first. Nothing typed finds nothing.
 */
export function findAirfields(airfields: readonly Airfield[], query: string, limit = 8): Airfield[] {
  const asked = telling(wordsOf(query))
  if (!asked.length) return []
  return airfields
    .flatMap((airfield) => {
      const rank = rankOf(airfield, asked)
      return rank === null ? [] : [{ airfield, rank }]
    })
    .sort((a, b) => a.rank - b.rank
      || AIRFIELD_KINDS.indexOf(a.airfield.kind) - AIRFIELD_KINDS.indexOf(b.airfield.kind)
      || a.airfield.name.localeCompare(b.airfield.name, 'cs'))
    .slice(0, limit)
    .map(({ airfield }) => airfield)
}
