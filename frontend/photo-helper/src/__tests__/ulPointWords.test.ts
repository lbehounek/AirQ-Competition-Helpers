/** What a user of the ultralight discipline reads: names of points, titles of sheets, order by name. */
import { describe, expect, it } from 'vitest';
import type { Discipline } from '@airq/shared-discipline';
import { locales } from '../locales';
import { buildTourSteps } from '../onboarding/photoHelperTour';
import { titlesAfterEdit } from '../utils/autoPrefillSetTitle';
import { byName, byPointInName } from '../utils/photoNameOrder';
import { pointWordsOf, shownLabels } from '../utils/pointWords';
import { shownTitles } from '../utils/shownTitles';

/** Everything that is not Czech ultralights reads what is stored. */
const AS_STORED: Array<[Discipline, 'cz' | 'en']> = [['rally', 'cz'], ['rally', 'en'], ['precision', 'cz'], ['precision', 'en'], ['ul', 'en']];
const laa = pointWordsOf('ul', 'cz');
const titles = (set1: string, set2: string) => ({ set1, set2 });

describe('names of points', () => {
  it('are VBT, OB and KBT in Czech ultralights; labels of track photos stay', () => {
    expect(laa.names).toEqual({ sp: 'VBT', tp: 'OB', fp: 'KBT' });
    expect(shownLabels({ set1: ['SP', 'TP1', 'TP12'], set2: ['FP', '11', ''] }, laa)).toEqual({ set1: ['VBT', 'OB1', 'OB12'], set2: ['KBT', '11', ''] });
  });

  it.each(AS_STORED)('are SP, TP and FP in %s (%s)', (discipline, locale) => {
    const words = pointWordsOf(discipline, locale);
    expect(words.names).toEqual({ sp: 'SP', tp: 'TP', fp: 'FP' });
    expect(['SP', 'TP1', 'FP', 'A', '7', ''].map(words.shown)).toEqual(['SP', 'TP1', 'FP', 'A', '7', '']);
  });

  it('are in the tour, which says SP and FP to everybody else', () => {
    const t = (key: string, params: Record<string, string | number> = {}) => {
      const text = key.split('.').reduce<unknown>((level, name) => (level as Record<string, unknown>)?.[name], locales.cz);
      return String(text).replace(/\{\{(\w+)\}\}/g, (_all, name: string) => String(params[name]));
    };
    const told = (steps: ReturnType<typeof buildTourSteps>) => steps.map(s => s.popover?.description).join(' ');
    expect(told(buildTourSteps(t, false, laa.names))).toContain('VBT·KBT');
    expect(told(buildTourSteps(t))).toContain('SP·FP');
    expect(told(buildTourSteps(t))).not.toMatch(/\{\{|undefined/);
  });
});

describe('titles of the track sheets', () => {
  it('nobody has touched are in the words of the rules, whatever the competition was before', () => {
    expect(shownTitles(titles('SP - TPX', 'TPX - FP'), laa.names)).toEqual(titles('VBT - OBX', 'OBX - KBT'));
    // Created for precision flying, the discipline changed later.
    expect(shownTitles(titles('SP - FP', ''), laa.names)).toEqual(titles('VBT - KBT', ''));
  });

  it.each([
    ['SP - TP3', 'TP3 - FP'], ['VBT - OB3', 'OB3 - KBT'], ['sp - tpx', ''], ['SP - FP', 'TP3 - FP'], ['Trať SP - TPX', 'TPX - FP večer'], ['', ''],
  ])('the user typed stay as typed: %s / %s', (set1, set2) => {
    expect(shownTitles(titles(set1, set2), laa.names)).toEqual(titles(set1, set2));
  });

  it.each(AS_STORED)('are as stored in %s (%s)', (discipline, locale) => {
    const { names } = pointWordsOf(discipline, locale);
    for (const pair of [titles('SP - TPX', 'TPX - FP'), titles('SP - FP', ''), titles('VBT - OBX', 'OBX - KBT')]) {
      expect(shownTitles(pair, names)).toEqual(pair);
    }
  });
});

describe('the second title after the first one is typed', () => {
  const untouched = titles('SP - TPX', 'TPX - FP');

  it.each([
    ['VBT - OB3', 'OB3 - KBT'], ['vbt - ob 3', 'OB 3 - KBT'], ['SP - TP3', 'TP3 - FP'], ['VBT - OB12', 'OB12 - KBT'],
  ])('in ultralights follows in the same wording: %s', (typed, second) => {
    expect(titlesAfterEdit(untouched, 'set1', typed, true)).toEqual(titles(typed, second));
  });

  it('in ultralights follows again after a correction', () => {
    expect(titlesAfterEdit(titles('VBT - OB3', 'OB3 - KBT'), 'set1', 'VBT - OB4', true)).toEqual(titles('VBT - OB4', 'OB4 - KBT'));
  });

  it('in ultralights never replaces one the user typed', () => {
    expect(titlesAfterEdit(titles('SP - TPX', 'Druhá část'), 'set1', 'VBT - OB3', true)).toEqual({ set1: 'VBT - OB3' });
    expect(titlesAfterEdit(titles('VBT - OB3', 'OB4 - KBT'), 'set1', 'VBT - OB5', true)).toEqual({ set1: 'VBT - OB5' });
  });

  it.each(['VBT - OBX', 'VBT', 'Trať B', ''])('does not follow from a title without a point: "%s"', typed => {
    expect(titlesAfterEdit(untouched, 'set1', typed, true)).toEqual({ set1: typed });
  });

  it('in rally is replaced as always, and the words of ultralights mean nothing there', () => {
    expect(titlesAfterEdit(titles('SP - TPX', 'Druhá část'), 'set1', 'SP - TP3')).toEqual(titles('SP - TP3', 'TP3 - FP'));
    expect(titlesAfterEdit(untouched, 'set1', 'VBT - OB3')).toEqual({ set1: 'VBT - OB3' });
    expect(titlesAfterEdit(untouched, 'set2', 'SP - TP3')).toEqual({ set2: 'SP - TP3' });
  });
});

describe('photos ordered by the points in their names', () => {
  const names = ['kbt.jpg', 'ob10.jpg', 'obora.jpg', 'ob4.jpg', 'VBT - kostel.jpg', 'TP 2.jpg'];

  it('go from VBT to KBT, one without a point before the last', () => {
    expect([...names].sort(byPointInName)).toEqual(['VBT - kostel.jpg', 'TP 2.jpg', 'ob4.jpg', 'ob10.jpg', 'obora.jpg', 'kbt.jpg']);
    expect(['FP.jpg', 'TP1.jpg', 'SP.jpg'].sort(byPointInName)).toEqual(['SP.jpg', 'TP1.jpg', 'FP.jpg']);
  });

  it('without points stay in the order of names', () => {
    const plain = ['IMG_10.jpg', 'IMG_9.jpg', 'a.jpg'];
    expect([...plain].sort(byPointInName)).toEqual([...plain].sort(byName));
  });
});
