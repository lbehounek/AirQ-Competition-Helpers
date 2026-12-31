/**
 * Undo with a photo open in the dialog (review of 2026-12-31). White balance and the circle
 * are objects, made anew for what the dialog shows and for what it stores, and they were
 * compared as objects. So the value just set stayed on the screen after Ctrl+Z, although an
 * older one was stored, and the next pan of the photo stored it again.
 *
 * Real dialog and controls; only the canvas is replaced, jsdom cannot draw.
 */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { PhotoEditorModalBody } from '../components/PhotoEditorModalBody';
import type { ApiPhoto } from '../types/api';
import type { CanvasState } from '../utils/canvasStatePatch';
import { makeCanvasState } from './support/testHelpers';

vi.mock('../contexts/I18nContext', () => ({
  useI18n: () => ({ locale: 'cz', t: (key: string) => key }),
}));
vi.mock('../components/PhotoEditorApi', () => ({
  PhotoEditorApi: ({ photo, onUpdate }: { photo: ApiPhoto; onUpdate: (state: CanvasState) => void }) => (
    <button onClick={() => onUpdate({ ...photo.canvasState, position: { x: 5, y: 6 } })}>pan</button>
  ),
}));

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

const START = makeCanvasState({
  brightness: 10,
  whiteBalance: { temperature: 36, tint: 0, auto: false },
  circle: { x: 50, y: 50, radius: 55, color: 'red', visible: true },
});

/** The dialog over a page that stores what it sends. `store` is an undo or a redo. */
function openDialog() {
  let state = START;
  let store = (_next: CanvasState) => {};
  function Page() {
    const [canvasState, setCanvasState] = useState(START);
    state = canvasState;
    store = next => act(() => setCanvasState(next));
    const photo: ApiPhoto = { id: 'p', sessionId: 's', url: 'blob:x', filename: 'p.jpg', label: '', canvasState };
    return (
      <PhotoEditorModalBody
        selected={{ photo, setKey: 'set1', label: 'A' }} sessionMode="track"
        onUpdate={(_set, _id, delta) => setCanvasState(prev => ({ ...prev, ...delta }))}
        onClose={() => {}} modalIndex={0} modalCount={1} canPrev={false} canNext={false} onNavigate={() => {}} onStartTour={() => {}}
        photosOnSheets={1}
      />
    );
  }
  render(<Page />);
  return { stored: () => state, undoTo: (next: CanvasState) => store(next) };
}
const slider = (name: string) => screen.getByLabelText(name, { selector: 'input' });
const settle = () => act(() => { vi.advanceTimersByTime(300); });
/** One press of the arrow on a slider, stored. */
const nudge = (name: string) => {
  fireEvent.keyDown(slider(name), { key: 'ArrowRight' });
  settle();
};

describe('undo with a photo open in the dialog (2026-12-31)', () => {
  it.each([
    ['controls.temperature', '36', (s: CanvasState) => s.whiteBalance],
    ['controls.tint', '0', (s: CanvasState) => s.whiteBalance],
    ['controls.circleMode.radius', '55', (s: CanvasState) => s.circle],
    ['controls.brightness', '10', (s: CanvasState) => s.brightness],
  ] as const)('%s shows the value of before, and the next pan does not store the undone one', (name, before, setting) => {
    const { stored, undoTo } = openDialog();
    nudge(name);
    expect(setting(stored())).not.toEqual(setting(START));
    expect(slider(name)).not.toHaveValue(before);

    undoTo(START);
    expect(slider(name)).toHaveValue(before);
    fireEvent.click(screen.getByText('pan'));
    settle();
    expect(stored()).toEqual({ ...START, position: { x: 5, y: 6 } });
  });
});
