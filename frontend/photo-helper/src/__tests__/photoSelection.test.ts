import { describe, expect, it } from 'vitest';
import { extendTo, NOTHING_SELECTED, onlyPresent, togglePhoto, type Selection } from '../utils/photoSelection';

const groups = [['a', 'b', 'c', 'd', 'e'], ['t', 'u', 'v']];
const ids = (selection: Selection) => [...selection.ids].sort().join('');
const pick = (...photos: string[]) => photos.reduce(togglePhoto, NOTHING_SELECTED);

describe('selecting photos (2026-12-31)', () => {
  it('one by one, and out again', () => {
    expect(ids(pick('a', 'c', 'a'))).toBe('c');
  });

  it('a range goes from the last one picked, and gets shorter again', () => {
    const far = extendTo(pick('a', 'c'), groups, 'e');
    expect(ids(far)).toBe('acde');
    expect(ids(extendTo(far, groups, 'd'))).toBe('acd');
    expect(ids(extendTo(far, groups, 'b'))).toBe('abc');
  });

  it('does not run from a sheet to the unplaced photos', () => {
    expect(ids(extendTo(pick('b'), groups, 'u'))).toBe('bu');
  });

  it('begins where the keyboard was when nothing was picked', () => {
    expect(ids(extendTo(NOTHING_SELECTED, groups, 'c', 'b'))).toBe('bc');
    expect(ids(extendTo(NOTHING_SELECTED, groups, 'c'))).toBe('c');
  });

  it('forgets photos that are gone, and is the same object when none is', () => {
    const selection = pick('a', 'b');
    expect(onlyPresent(selection, new Set(['a', 'b', 'c']))).toBe(selection);
    expect(onlyPresent(selection, new Set(['a']))).toMatchObject({ anchor: null, ids: new Set(['a']) });
  });
});
