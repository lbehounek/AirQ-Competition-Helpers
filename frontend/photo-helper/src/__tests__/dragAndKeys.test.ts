import { describe, expect, it } from 'vitest';
import { cellByArrow } from '../utils/gridKeys';
import { historyKey } from '../hooks/useHistoryKeys';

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

  it('does nothing in an open menu, such as the one of the PDF: it covers the page (2027-01-01)', () => {
    const menu = Object.assign(document.createElement('ul'), { innerHTML: '<li role="menuitem"></li>' });
    menu.setAttribute('role', 'menu');
    document.body.append(menu);
    let result: ReturnType<typeof historyKey> = null;
    const listener = (event: KeyboardEvent) => { result = historyKey(event); };
    window.addEventListener('keydown', listener);
    menu.firstElementChild!.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, key: 'z', ctrlKey: true }));
    window.removeEventListener('keydown', listener);
    menu.remove();
    expect(result).toBeNull();
  });
});
