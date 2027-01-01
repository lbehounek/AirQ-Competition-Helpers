import { describe, expect, it } from 'vitest'
import {
  AIRFIELD_KINDS, CourseDataError, courseDataReader, findAirfields, readAirfields, type Airfield, type AirfieldKind, type LngLat,
} from '../src/index.ts'

const at: LngLat = [15, 50]
const one = (name: string, kind: AirfieldKind, code?: string, also?: string): Airfield => ({ name, kind, at, ...(code && { code }), ...(also && { also }) })
/** Not in the order of any answer below, so that the order comes from the search. */
const AIRFIELDS = [
  one('Želeč Airstrip', 'strip'),
  one('Letiště Opava - Kylešovice', 'ultralight', 'ULOPAK'),
  one('Opava', 'ultralight', 'LKOPAV'),
  one('Brno-Medlánky', 'airfield', 'LKCM'),
  one('Letiště Brno Tuřany', 'airport', 'LKTB'),
  one('Letiště Zbraslavice', 'airfield', 'LKZB'),
  one('Letiště Ústí Nad Orlicí', 'airfield', 'LKUO'),
  one('Letiště Ústí nad Labem', 'airfield', 'LKUL'),
  one('Letiště České Budějovice', 'airfield', 'LKCS', 'Letiště Planá'),
  one('Letiště Kříženec Planá', 'ultralight', 'LKKRIZ'),
  one('21. základna taktického letectva „Zvolenská“', 'military', 'LKCV', 'Čáslav Air Base'),
  one('Letiště Velké Poříčí', 'airfield', 'LKVP'),
  one('Letiště Hradčany', 'ultralight', 'LKHRAD'),
]
const found = (query: string, limit?: number) => findAirfields(AIRFIELDS, query, limit).map(({ name, code }) => code ?? name)

describe('an airfield is found', () => {
  it.each<[string, string, string[]]>([
    ['by its ICAO code', 'LKTB', ['LKTB']],
    ['by a code in any case', ' lkcm ', ['LKCM']],
    ['by its national code', 'lkkriz', ['LKKRIZ']],
    ['by the code without the country', 'tb', ['LKTB']],
    ['without diacritics', 'cesk', ['LKCS']],
    ['with diacritics typed another way', 'ČESKÉ BUDĚJOVICE'.normalize('NFD'), ['LKCS']],
    ['by the second word of its name', 'medl', ['LKCM']],
    ['by words in another order', 'turany brno', ['LKTB']],
    ['by the code and the name', 'lktb brno', ['LKTB']],
    ['by a part inside a word', 'aslavic', ['LKZB']],
    ['whatever is between the words', 'brno, medlanky', ['LKCM']],
    ['with the word every airfield has', 'letiště zbraslavice', ['LKZB']],
    ['by its other name', 'čáslav', ['LKCV']],
    ['without a code', 'zelec', ['Želeč Airstrip']],
  ])('%s', (_how, query, codes) => { expect(found(query)).toEqual(codes) })

  it.each<[string, string, string[]]>([
    ['the exact name before a longer one', 'opava', ['LKOPAV', 'ULOPAK']],
    ['the airport before the airfield', 'brno', ['LKTB', 'LKCM']],
    ['its own name before a name nearby', 'planá', ['LKCS', 'LKKRIZ']],
    ['equally good ones by the alphabet', 'usti nad', ['LKUL', 'LKUO']],
    ['the exact code before the codes that begin so', 'LKUL', ['LKUL']],
  ])('with the best first: %s', (_what, query, codes) => { expect(found(query)).toEqual(codes) })

  it('at most as many times as asked, each once', () => {
    expect(found('lk', 3)).toHaveLength(3)
    const all = found('l', 100)
    expect(new Set(all).size).toBe(all.length)
  })
  it.each(['', '   ', '-', 'nowhere', 'brno opava', 'lktbx'])('not by %j', (query) => { expect(found(query)).toEqual([]) })
  it('while the word "letiště" is still being typed', () => { expect(found('letišt')).toHaveLength(8) })
  it('without a change of the list', () => {
    const before = [...AIRFIELDS]
    found('l')
    expect(AIRFIELDS).toEqual(before)
  })
})

describe('the list of airfields', () => {
  const file = { format: 1, data: '2026-10-27', attribution: '', airfields: AIRFIELDS }
  const reader = (answer: unknown) => courseDataReader('data', () =>
    answer instanceof Error ? Promise.reject(answer)
      : Promise.resolve(typeof answer === 'number' ? new Response('', { status: answer }) : new Response(typeof answer === 'string' ? answer : JSON.stringify(answer))))

  it('is read as it is', async () => { expect(await readAirfields(reader(file))).toEqual(file) })
  it.each<[string, unknown, string]>([
    ['is not there, as in data before 2026-12-31', 404, 'missing'], ['is the page of the application', '<!doctype html>', 'missing'],
    ['meets no network', new TypeError('Failed to fetch'), 'unreachable'], ['meets a broken server', 503, 'unreachable'],
    ['is cut short', '{"format":1', 'damaged'], ['is of another format', { ...file, format: 2 }, 'damaged'], ['is empty', { ...file, airfields: [] }, 'damaged'],
    ['is null', null, 'damaged'], ['has an entry without a place', { ...file, airfields: [{ ...AIRFIELDS[0], at: undefined }] }, 'damaged'],
    ['has a kind nobody knows', { ...file, airfields: [{ ...AIRFIELDS[0], kind: 'heliport' }] }, 'damaged'],
    ['has nothing for an entry', { ...file, airfields: [null] }, 'damaged'], ['has a place out of the world', { ...file, airfields: [{ ...AIRFIELDS[0], at: [50, 1500] }] }, 'damaged'],
  ])('that %s says so', async (_name, answer, failure) => {
    const error = await readAirfields(reader(answer)).then(() => null, (reason: unknown) => reason)
    expect(error).toBeInstanceOf(CourseDataError)
    expect(error).toMatchObject({ failure, path: 'airfields.json' })
  })
  it('has the kinds the search knows', () => { expect(new Set(AIRFIELDS.map(({ kind }) => kind))).toEqual(new Set(AIRFIELD_KINDS)) })
})
