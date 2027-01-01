/** The hint over a cell and what the drop then does come from one place (2026-12-31). */
import { describe, expect, it } from 'vitest';
import { planDrop, spotAt } from '../utils/sheetDrop';

const cell = (index: number, photos = ['a', 'b', 'c', 'd'], capacity = 9) => ({ index, photos, capacity });
const sheet = { kind: 'slot', setKey: 'set1', index: 1, photoId: 'b' } as const;
const other = { kind: 'slot', setKey: 'set2', index: 0, photoId: 'x' } as const;
const tray = { kind: 'tray', photoId: 't' } as const;
const several = { ...sheet, photoIds: ['b', 't'] };

it.each([[0, 'leftEdge'], [0.27, 'leftEdge'], [0.3, 'left'], [0.7, 'right'], [0.75, 'rightEdge']] as const)('%s of the width is %s', (part, spot) => {
  expect(spotAt(50 + 100 * part, { left: 50, width: 100 })).toBe(spot);
});
it('a cell without a size yet counts as its middle', () => {
  expect(spotAt(0, { left: 0, width: 0 })).toBe('left');
});

describe('one photo', () => {
  it.each([
    ['middle of a photo', sheet, cell(3), 'left', 'swap', { do: 'swap', photoId: 'b', withId: 'd' }],
    ['middle, from the other sheet', other, cell(3), 'right', 'swap', { do: 'swap', photoId: 'x', withId: 'd' }],
    ['middle, an unplaced one', tray, cell(3), 'left', 'replace', { do: 'swap', photoId: 't', withId: 'd' }],
    ['left edge', sheet, cell(3), 'leftEdge', 'before', { do: 'insert', photoIds: ['b'], at: 3 }],
    ['right edge', sheet, cell(3), 'rightEdge', 'after', { do: 'insert', photoIds: ['b'], at: 4 }],
    // Getting in between there would leave it where it is.
    ['edge next to its own place', sheet, cell(2), 'leftEdge', 'swap', { do: 'swap', photoId: 'b', withId: 'c' }],
    ['edge on a full sheet, from elsewhere', other, cell(3, undefined, 4), 'leftEdge', 'swap', { do: 'swap', photoId: 'x', withId: 'd' }],
    ['edge on a full sheet, its own photo', sheet, cell(3, undefined, 4), 'rightEdge', 'after', { do: 'insert', photoIds: ['b'], at: 4 }],
    ['itself', sheet, cell(1), 'left', null, null],
    ['the first free cell, from elsewhere', tray, cell(4), 'left', 'place', { do: 'insert', photoIds: ['t'], at: 4 }],
    ['a later free cell', tray, cell(7), 'left', 'toEnd', { do: 'insert', photoIds: ['t'], at: 4 }],
    ['a free cell of its own sheet', sheet, cell(6), 'left', 'toEnd', { do: 'insert', photoIds: ['b'], at: 4 }],
    ['a free cell, being the last already', { ...sheet, photoId: 'd' }, cell(4), 'left', null, null],
  ] as const)('%s', (_name, dragged, on, spot, hint, drop) => {
    expect(planDrop(dragged, on, spot)).toEqual({ hint, drop });
  });
});

describe('several photos', () => {
  it.each([
    ['left half', cell(3), 'left', 'before', 3],
    ['right half', cell(3), 'right', 'after', 4],
    ['a free cell', cell(6), 'left', 'toEnd', 4],
  ] as const)('%s', (_name, on, spot, hint, at) => {
    expect(planDrop(several, on, spot)).toEqual({ hint, drop: { do: 'insert', photoIds: ['b', 't'], at } });
  });
  it('without room for all it says so and does nothing; on one of them nothing either', () => {
    expect(planDrop(several, cell(3, undefined, 4), 'left')).toEqual({ hint: 'noRoom', drop: null });
    expect(planDrop({ ...tray, photoIds: ['t', 'u'] }, cell(4, undefined, 5), 'left')).toEqual({ hint: 'noRoom', drop: null });
    expect(planDrop(several, cell(1), 'left')).toEqual({ hint: null, drop: null });
  });
});

it('on a sheet over its limit the order can still be changed, only nothing can be added (2027-01-01)', () => {
  const ten = ['a', 'b', 'c', 'd', '5', '6', '7', '8', '9', '10'];
  expect(planDrop(sheet, cell(5, ten), 'rightEdge')).toEqual({ hint: 'after', drop: { do: 'insert', photoIds: ['b'], at: 6 } });
  expect(planDrop({ ...sheet, photoIds: ['a', 'b'] }, cell(5, ten), 'right').hint).toBe('after');
  expect(planDrop(several, cell(5, ten), 'right').hint).toBe('noRoom');
  expect(planDrop(other, cell(5, ten), 'rightEdge').hint).toBe('swap');
});

it('files from outside only say where they go', () => {
  expect(planDrop(null, cell(2), 'left')).toEqual({ hint: 'files', drop: null });
});
