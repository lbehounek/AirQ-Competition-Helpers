// The words of the question before a changed course is stored (2026-12-31): they say what will
// be and not what is, and name every photo and sign they count.

import { renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { CourseChanges, GroundMarker, PhotoMarker } from '@airq/shared-route-core'
import { I18nProvider, useI18n } from '../../contexts/I18nContext'
import { courseChangeLines } from '../courseChangeLines'
import type { CourseQuestion } from '../courseQuestion'

const NOTHING: CourseChanges = {
  corridors: { gained: [], lost: [], moved: [] }, renumbered: [], otherLeg: [], outside: [], distances: [], otherSet: [],
  photoNames: [], titles: [], setBreak: null, lostSetBreak: null,
}
const photo = (id: string, more: Partial<PhotoMarker> = {}): PhotoMarker => ({ id, name: `${id}.jpg`, lng: 15, lat: 50, ...more })
const PHOTOS = [photo('a', { label: 'A' }), photo('b', { label: 'B' }), photo('x'), photo('y'), photo('z'), photo('old', { label: 'C', flag: 'reject' })]
const SIGNS = (['LETTER_A', 'HOOK', 'HOOK'] as const).map((type, i): GroundMarker => ({ id: `s${i}`, lng: 15, lat: 50, type }))
const LEG = { from: 'TP 6', to: 'TP 7' }, NEXT = { from: 'TP 7', to: 'FP' }

afterEach(() => localStorage.clear())
/** The texts of the app in this language. */
function translate(locale: 'cz' | 'en') {
  localStorage.setItem('app-locale', locale)
  return renderHook(() => useI18n(), { wrapper: I18nProvider }).result.current.t
}

/** The lines for these changes. */
function say(changes: Partial<CourseChanges>, locale: 'cz' | 'en' = 'cz'): string[] {
  const question: CourseQuestion = {
    source: 'drawing', hasCourse: true, replaces: { drawing: false, draft: false }, fileLoss: null, otherSetIfRenamed: [], splitChoices: [],
    changes: { ...NOTHING, ...changes },
  }
  return courseChangeLines(translate(locale), locale, question, changes.otherSet ?? [], PHOTOS, SIGNS).map(({ text }) => text)
}
const outside = (ids: readonly string[], leg: typeof LEG | null = LEG) => ids.map((id) => ({ kind: 'photo' as const, id, leg }))
const sign = (id: string) => ({ kind: 'sign' as const, id })

describe('photos that will be outside the corridor', () => {
  it('are named by their letters, and without one by their leg', () => {
    expect(say({ outside: outside(['b', 'a']) })).toEqual(['Po změně budou 2 fotky mimo koridor: A, B'])
    expect(say({ outside: outside(['x', 'y']) })).toEqual(['Po změně budou 2 fotky mimo koridor: bez štítku v úseku TP 6 → TP 7 (2)'])
    expect(say({ outside: [...outside(['x', 'a', 'y']), ...outside(['z'], NEXT)] }))
      .toEqual(['Po změně budou 4 fotky mimo koridor: A; bez štítku v úsecích TP 6 → TP 7 (2), TP 7 → FP'])
  })
  it('are counted also when no leg is near', () => {
    expect(say({ outside: outside(['x'], null) })).toEqual(['Po změně bude 1 fotka mimo koridor: bez štítku daleko od trati'])
    expect(say({ outside: [...outside(['a'], null), ...outside(['x', 'y'], null)] }, 'en'))
      .toEqual(['After the change, 3 photos will be outside the corridor: A; without a label, far from the course'])
  })
  it('are followed by the signs', () => {
    expect(say({ outside: ['s0', 's1', 's2'].map((id) => ({ ...sign(id), leg: LEG })) })).toEqual(['Po změně budou 3 znaky mimo koridor: Háček (2), Písmeno A'])
  })
})

it('every other line names what it counts, too', () => {
  expect(say({
    distances: [{ kind: 'photo', id: 'b', from: 1, to: 2 }, { kind: 'photo', id: 'a', from: 1, to: 2 }, { ...sign('s0'), from: 1, to: 2 }],
    otherLeg: [{ kind: 'photo', id: 'x', from: 'SP', to: 'TP 1' }, { ...sign('s1'), from: 'SP', to: 'TP 1' }],
    otherSet: [{ id: 'a', photoId: 'p', from: 'set1', to: 'set2' }],
  })).toEqual([
    '1 fotka bude patřit k jinému úseku: x.jpg', '1 znak bude patřit k jinému úseku: Háček',
    '2 fotkám se změní vzdálenost v odpovědním listu: A, B', '1 znaku se změní vzdálenost v odpovědním listu: Písmeno A',
    '1 fotka přejde do druhé sady (A); v editoru se přesune na druhý list',
  ])
})

// "1 znak je teď mimo koridor" sounded as if it had already happened.
it.each([['cz', /(^|\s)(teď|je|jsou|má|mají|není)(\s|$)/], ['en', /\b(now|is|are|has|have moved)\b/]] as const)('nothing is said as if it had happened (%s)', (locale, present) => {
  const all = say({
    corridors: { gained: [LEG], lost: [LEG], moved: [LEG] }, renumbered: [{ from: 'TP 8', to: 'TP 7' }],
    outside: outside(['a']), distances: [{ kind: 'photo', id: 'a', from: 1, to: null }], otherLeg: [{ kind: 'photo', id: 'a', from: 'SP', to: null }],
    otherSet: [{ id: 'a', photoId: 'p', from: 'set1', to: null }], lostSetBreak: 'TP 3',
    photoNames: [{ photoId: 'p', from: 'tp4', point: 'TP 4', now: 'TP 5', to: 'tp5' }, { photoId: 'q', from: 'tp9', point: 'TP 9', now: null, to: null }],
    titles: [{ title: 'x', mention: 'TP4', now: 'TP 5' }, { title: 'x', mention: 'TP9', now: null }],
  }, locale)
  expect(all).toHaveLength(13)
  for (const text of all) expect(text).not.toMatch(present)
  for (const text of all) expect(text, 'a text is missing').not.toMatch(/course\.change|\{\{/)
})
