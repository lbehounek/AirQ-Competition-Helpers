import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import { UndoMessage } from '../components/UndoMessage';
import { HistoryButtons } from '../components/toolbar/HistoryButtons';
import { MapPhotosLine } from '../components/MapPhotosLine';
import { PdfStatus, type PdfToolsProps } from '../components/toolbar/PdfTools';
import { I18nProvider } from '../contexts/I18nContext';
import { useUndoControl } from '../hooks/useUndoControl';
import type { ShownStep } from '../hooks/useSessionHistory';
import cs from '../locales/cs.json';
import en from '../locales/en.json';

beforeEach(() => window.localStorage.setItem('app-locale', 'cz'));
afterEach(() => { cleanup(); vi.useRealTimers(); });

const step = (id: number, kind: ShownStep['kind'], count?: number): ShownStep => ({ id, kind, count });

/** The hook over a history of two stacks, as the session keeps it. */
function setup(undoSteps: ShownStep[], start: { photoOpen?: boolean; blocked?: boolean } = {}) {
  const stacks = { undo: [...undoSteps], redo: [] as ShownStep[] };
  const take = (from: 'undo' | 'redo', to: 'undo' | 'redo') => vi.fn((stepId?: number) => {
    const last = stacks[from].at(-1);
    if (!last || (stepId !== undefined && last.id !== stepId)) return false;
    stacks[from].pop();
    stacks[to].push(last);
    return true;
  });
  const undo = take('undo', 'redo');
  const redo = take('redo', 'undo');
  const onDone = vi.fn();
  const hook = renderHook((props: { photoOpen?: boolean; blocked?: boolean }) => useUndoControl({
    history: { undo: stacks.undo.at(-1) ?? null, redo: stacks.redo.at(-1) ?? null },
    undo, redo, onDone, blocked: props.blocked ?? false, photoOpen: props.photoOpen ?? false,
  }), { initialProps: start });
  return { ...hook, undo, redo, onDone, stacks };
}
const press = (init: KeyboardEventInit) => act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { ...init, cancelable: true })); });

describe('undo by keys and by the message', () => {
  it('tells about a removal, then that it was taken back, and offers to do it again', () => {
    const { result, undo, redo, onDone } = setup([step(1, 'toTray', 1)]);
    expect(result.current.news).toEqual({ what: 'done', step: step(1, 'toTray', 1) });
    press({ key: 'z', ctrlKey: true });
    expect(undo).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(result.current.news).toEqual({ what: 'takenBack', step: step(1, 'toTray', 1) });
    press({ key: 'y', ctrlKey: true });
    expect(redo).toHaveBeenCalledTimes(1);
    expect(result.current.news?.what).toBe('done');
  });

  it('does not announce the step before again once the newer one is taken back', () => {
    const { result } = setup([step(1, 'delete', 1), step(2, 'move')]);
    expect(result.current.news).toBeNull(); // A move is seen on the screen.
    press({ key: 'z', ctrlKey: true });
    expect(result.current.news).toEqual({ what: 'takenBack', step: step(2, 'move', undefined) });
    act(() => result.current.closeNews());
    expect(result.current.news).toBeNull();
  });

  it('does nothing under a question or a running export', () => {
    const { undo, result } = setup([step(1, 'delete', 1)], { blocked: true });
    press({ key: 'z', ctrlKey: true });
    act(() => result.current.run('undo'));
    expect(undo).not.toHaveBeenCalled();
  });

  it('waits with a photo open, for the change just being made in the dialog', () => {
    vi.useFakeTimers();
    const { undo } = setup([step(1, 'edit')], { photoOpen: true });
    press({ key: 'z', ctrlKey: true });
    expect(undo).not.toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(300); });
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it('2026-12-31: with a photo open two quick presses take back two steps, and the message names the last', () => {
    vi.useFakeTimers();
    const { undo, redo, result, stacks } = setup([step(1, 'delete', 1), step(2, 'edit'), step(3, 'edit')], { photoOpen: true });
    press({ key: 'z', ctrlKey: true });
    act(() => { vi.advanceTimersByTime(120); });
    press({ key: 'z', ctrlKey: true });
    act(() => { vi.advanceTimersByTime(300); });
    expect(undo).toHaveBeenCalledTimes(2);
    expect(stacks.undo).toEqual([step(1, 'delete', 1)]);
    expect(result.current.news).toEqual({ what: 'takenBack', step: step(2, 'edit') });

    // A held key works while it is held, and different ones keep their order.
    for (let i = 0; i < 10; i++) {
      press({ key: i % 2 ? 'z' : 'y', ctrlKey: true });
      act(() => { vi.advanceTimersByTime(40); });
    }
    expect(redo).toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(300); });
    expect(redo).toHaveBeenCalledTimes(5);
    expect(undo).toHaveBeenCalledTimes(7);
  });
});

describe('the message', () => {
  const show = (props: Partial<React.ComponentProps<typeof UndoMessage>>) => {
    const spies = { onUndo: vi.fn(), onRedo: vi.fn(), onClose: vi.fn(), onShowSheets: vi.fn() };
    render(<I18nProvider><UndoMessage news={null} placedAll={null} mode="track" {...spies} {...props} /></I18nProvider>);
    return spies;
  };

  it('takes back only the step it names', () => {
    const { onUndo } = show({ news: { what: 'done', step: step(7, 'delete', 1) } });
    expect(screen.getByTestId('undo-message')).toHaveTextContent('Fotka je smazaná.');
    fireEvent.click(screen.getByRole('button', { name: cs.undo.undo }));
    expect(onUndo).toHaveBeenCalledWith(7);
  });

  it('says what did not fit, in correct Czech', () => {
    show({ news: { what: 'done', step: step(1, 'placeAll', 18) }, placedAll: { placed: 18, left: 4, withoutTime: 1 } });
    expect(screen.getByTestId('undo-message')).toHaveTextContent(
      '18 fotek je nově na listech. 4 se nevešly a zůstaly mezi nezařazenými. 1 nemá čas pořízení, proto je na konci podle názvu.');
  });

  it('2026-12-31: does not call all placed photos the last ones when none has a time', () => {
    const placed = (count: number) =>
      show({ news: { what: 'done', step: step(count, 'placeAll', count) }, placedAll: { placed: count, left: 0, withoutTime: count } });
    placed(18);
    expect(screen.getByTestId('undo-message')).toHaveTextContent('18 fotek je nově na listech. Žádná nemá čas pořízení, proto jsou seřazené podle názvu.');
    cleanup();
    placed(1);
    expect(screen.getByTestId('undo-message')).not.toHaveTextContent('čas');
  });

  it('shows the other sheets a photo was sent to', () => {
    const { onShowSheets } = show({ news: { what: 'done', step: { ...step(1, 'toTurning', 1), mode: 'turningpoint' } } });
    fireEvent.click(screen.getByRole('button', { name: cs.undo.show }));
    expect(onShowSheets).toHaveBeenCalledWith('turningpoint');
    cleanup();
    // Also after "Place on sheets", when the user has switched the kind meanwhile.
    show({ mode: 'turningpoint', news: { what: 'done', step: { ...step(2, 'placeAll', 3), mode: 'track' } } });
    expect(screen.getByRole('button', { name: cs.undo.show })).toBeInTheDocument();
    cleanup();
    show({ news: { what: 'done', step: { ...step(3, 'placeAll', 3), mode: 'track' } } });
    expect(screen.queryByRole('button', { name: cs.undo.show })).toBeNull();
  });

  it('has its texts for every kind of step, in both languages', () => {
    const kinds = Object.keys(cs.undo.step);
    expect(Object.keys(en.undo.step)).toEqual(kinds);
    for (const kind of Object.keys(cs.undo.done)) expect(kinds).toContain(kind);
    expect(Object.keys(en.undo.done)).toEqual(Object.keys(cs.undo.done));
  });
});

describe('the buttons in the bar', () => {
  it.each([
    ['Win32', 'Ctrl+Z', 'Control+Z', 'Control+Shift+Z'],
    ['MacIntel', '⌘Z', 'Meta+Z', 'Meta+Shift+Z'],
  ])('name the keys of the computer: %s (2026-12-31)', async (platform, shown, undoKeys, redoKeys) => {
    vi.spyOn(navigator, 'platform', 'get').mockReturnValue(platform);
    render(<I18nProvider><HistoryButtons history={{ undo: step(1, 'move'), redo: null }} onUndo={vi.fn()} onRedo={vi.fn()} /></I18nProvider>);
    // 2027-01-01: the same words as in the drawing of the course, with the step for a screen reader as well.
    const undo = screen.getByRole('button', { name: `Zpět: ${cs.undo.step.move}` });
    expect(undo).toHaveAttribute('aria-keyshortcuts', undoKeys);
    expect(screen.getByRole('button', { name: 'Znovu: není co' })).toHaveAttribute('aria-keyshortcuts', redoKeys);
    fireEvent.mouseOver(undo);
    expect(await screen.findByRole('tooltip')).toHaveTextContent(`(${shown})`);
    vi.restoreAllMocks();
  });
});

describe('photos waiting on the map (2026-12-31)', () => {
  it('leads to the map, and once closed says it again only about another photo', () => {
    const onGoToMap = vi.fn();
    const line = (ids: string[]) => <I18nProvider><MapPhotosLine photoIds={ids} onGoToMap={onGoToMap} leaving={false} /></I18nProvider>;
    const { rerender } = render(line([]));
    expect(screen.queryByTestId('photos-on-map')).toBeNull();
    rerender(line(['a', 'b']));
    expect(screen.getByTestId('photos-on-map')).toHaveTextContent('Na mapě máte 2 fotky, které sem ještě nejsou poslané.');
    fireEvent.click(screen.getByRole('button', { name: cs.mapPhotos.goToMap }));
    expect(onGoToMap).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole('button', { name: cs.common.close }));
    expect(screen.queryByTestId('photos-on-map')).toBeNull();
    rerender(line(['a']));
    expect(screen.queryByTestId('photos-on-map')).toBeNull();
    rerender(line(['a', 'c']));
    expect(screen.getByTestId('photos-on-map')).toBeInTheDocument();
  });
});

describe('the line about the PDF', () => {
  const show = (props: Partial<PdfToolsProps>) => render(
    <I18nProvider>
      <PdfStatus
        kind="track" sheets={{ track: 1, turningpoint: 0 }} disabled={false} preparing={null} progress={null}
        notice={null} finished={null} onCloseFinished={() => {}} onExport={() => {}} {...props}
      />
    </I18nProvider>,
  );

  it('is not there without a reason', () => {
    expect(show({}).container).toBeEmptyDOMElement();
  });

  it('never counts "photo 0 of 0" (2026-12-31)', () => {
    show({ progress: { phase: 'render', done: 0, total: 0 } as never });
    expect(screen.getByRole('status')).toHaveTextContent(cs.pdf.progress.preparing);
    expect(screen.getByRole('status')).not.toHaveTextContent('0');
  });
});
