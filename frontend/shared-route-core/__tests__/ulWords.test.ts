// Units, names and properties of the disciplines (shared-discipline): one source for the map,
// the editor and the prints.
import { describe, expect, it } from 'vitest'
import {
  DISCIPLINES, formatLength, getLabelsForDiscipline, isDiscipline, isUlClass, OFFERED_DISCIPLINES, photoNameAsStored, roundedIn, secondsAt, shownPointName,
  storedPointName, toMetres, traitsOf, UL_OFFERED, unitsOf,
} from '@airq/shared-discipline'

describe('units (LAA art. 2.8.2(a))', () => {
  it('are km and km/h in ultralight flying, NM and kt in the others', () => {
    expect(DISCIPLINES.map((discipline) => [discipline, unitsOf(discipline).length, unitsOf(discipline).speed])).toEqual([
      ['precision', 'NM', 'kt'], ['rally', 'NM', 'kt'], ['ul', 'km', 'km/h'],
    ])
  })
  it('print lengths to 0.01 in the language, and miles as they have been', () => {
    expect([formatLength(7424, 'km', 'cs-CZ'), formatLength(7424, 'km', 'en-GB'), formatLength(1852, 'NM', 'cs-CZ')]).toEqual(['7,42\u00A0km', '7.42\u00A0km', '1,00\u00A0NM'])
    expect([roundedIn(7425.1, 'km'), roundedIn(2778, 'NM'), toMetres(2, 'km'), toMetres(5, 'NM')]).toEqual([7.43, 1.5, 2000, 9260])
  })
  it('give the time of a leg in either speed', () => {
    expect([secondsAt(10_000, 100, 'km'), secondsAt(18_520, 100, 'NM')]).toEqual([360, 360])
  })
})

describe('names of the points', () => {
  it('are VBT, OB and KBT for a Czech user of the UL discipline, as the rules say', () => {
    expect(['SP', 'TP 1', 'TP4', 'CP_15', 'FP', 'TP 4 (les)', 'SC 2'].map((name) => shownPointName(name, 'ul', 'cs')))
      .toEqual(['VBT', 'OB 1', 'OB4', 'OB_15', 'KBT', 'OB 4 (les)', 'SC 2'])
  })
  it('stay as they are in English and in the other disciplines', () => {
    for (const name of ['SP', 'TP 1', 'FP']) {
      expect([shownPointName(name, 'ul', 'en'), shownPointName(name, 'rally', 'cs'), shownPointName(name, 'precision', 'cs')]).toEqual([name, name, name])
    }
  })
  it('come back from what people write to what is stored', () => {
    expect(['VBT', 'vbt', 'OB 1', 'ob4', 'KBT', 'TP 3', 'Obora 4', ' FP '].map(storedPointName)).toEqual(['SP', 'SP', 'TP 1', 'TP4', 'FP', 'TP 3', 'Obora 4', 'FP'])
    expect(['ob4.jpg', 'VBT - kostel.jpg', 'obora4.jpg', 'DSC_0123.JPG', 'kbtova.jpg'].map(photoNameAsStored)).toEqual(['TP4.jpg', 'SP - kostel.jpg', 'obora4.jpg', 'DSC_0123.JPG', 'kbtova.jpg'])
  })
})

describe('what a discipline is', () => {
  it('2.8.7(g)(1): photos of ultralights have numbers on two sheets', () => {
    expect(traitsOf('ul')).toEqual({ labels: 'numbers', labelsFixed: true, sheets: 2, answerSheet: true, bothSides: true, nearStartOption: false })
    expect(getLabelsForDiscipline('ul').slice(0, 3)).toEqual(['1', '2', '3'])
  })
  it('precision and rally are what they were', () => {
    expect(traitsOf('precision')).toEqual({ labels: 'numbers', labelsFixed: true, sheets: 1, answerSheet: false, bothSides: false, nearStartOption: false })
    expect(traitsOf('rally')).toEqual({ labels: 'letters', labelsFixed: false, sheets: 2, answerSheet: true, bothSides: true, nearStartOption: true })
  })
  it('the third one is known to the code and offered to nobody until its screens exist', () => {
    expect([isDiscipline('ul'), UL_OFFERED, OFFERED_DISCIPLINES]).toEqual([true, false, ['rally', 'precision']])
    expect([isUlClass('A'), isUlClass('B'), isUlClass('C'), isUlClass(undefined)]).toEqual([true, true, false, false])
  })
})
