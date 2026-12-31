import { describe, expect, it } from 'vitest';
import { dropHintFor } from '../utils/dropHint';
import { cellByArrow } from '../utils/gridKeys';
import { historyKey } from '../hooks/useHistoryKeys';

describe('what a drop will do is said before it (2026-12-31)', () => {
  const cell = (index: number, hasPhoto = true, setKey: 'set1' | 'set2' = 'set1') => ({ setKey, index, hasPhoto });
  const fromSheet = { kind: 'slot', setKey: 'set1', index: 2, photoId: 'p2' } as const;
  const fromTray = { kind: 'tray', photoId: 't' } as const;

  it.each([
    ['a tray photo on a photo', fromTray, cell(1), 'replace'],
    ['a tray photo on a free cell', fromTray, cell(5, false), 'place'],
    // The photo ends on the place of the one under the mouse; the others make room.
    ['a sheet photo further back', fromSheet, cell(4), 'after'],
    ['a sheet photo further ahead', fromSheet, cell(0), 'before'],
    ['a sheet photo on a free cell', fromSheet, cell(6, false), 'toEnd'],
    ['a sheet photo on itself', fromSheet, cell(2), null],
    ['a photo of the other sheet', fromSheet, cell(0, true, 'set2'), 'notHere'],
    ['files', null, cell(0), 'files'],
  ] as const)('%s', (_name, dragged, on, expected) => {
    expect(dropHintFor(dragged, on)).toBe(expected);
  });
});

describe('arrows on a sheet', () => {
  it.each([
    ['ArrowRight', 2, 3], ['ArrowLeft', 3, 2], ['ArrowDown', 1, 4], ['ArrowUp', 4, 1],
    // Out of the sheet, or something else than an arrow: the page may have it.
    ['ArrowLeft', 0, null], ['ArrowRight', 6, null], ['ArrowUp', 1, null], ['ArrowDown', 5, null], ['Home', 3, null],
  ] as const)('%s from %i leads to %s (7 photos in 3 columns)', (key, from, to) => {
    expect(cellByArrow(key, from, 3, 7)).toBe(to);
  });
});

describe('keys of undo', () => {
  /** What `init` pressed on `target` asks for. */
  const press = (init: KeyboardEventInit, target: HTMLElement = document.body) => {
    document.body.append(target === document.body ? '' : target);
    let result: ReturnType<typeof historyKey> = null;
    const listener = (event: KeyboardEvent) => { result = historyKey(event); };
    window.addEventListener('keydown', listener);
    target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, ...init }));
    window.removeEventListener('keydown', listener);
    return result;
  };
  const input = (type: string) => Object.assign(document.createElement('input'), { type });

  it.each([
    [{ key: 'z', ctrlKey: true }, 'undo'], [{ key: 'z', metaKey: true }, 'undo'],
    [{ key: 'Z', ctrlKey: true, shiftKey: true }, 'redo'], [{ key: 'y', ctrlKey: true }, 'redo'],
    // On a Czech keyboard the key printed Z lies where the English one has Y.
    [{ key: 'z', code: 'KeyY', ctrlKey: true }, 'undo'],
    [{ key: 'z' }, null], [{ key: 'z', ctrlKey: true, altKey: true }, null], [{ key: 'a', ctrlKey: true }, null],
  ] as const)('%j is %s', (init, expected) => {
    expect(press(init)).toBe(expected);
  });

  it('belongs to the text while the user is typing, but not to a slider', () => {
    const undo = { key: 'z', ctrlKey: true };
    expect(press(undo, input('text'))).toBeNull();
    expect(press(undo, input('number'))).toBeNull();
    expect(press(undo, document.createElement('textarea'))).toBeNull();
    expect(press(undo, input('range'))).toBe('undo');
    expect(press(undo, document.createElement('button'))).toBe('undo');
  });
});
