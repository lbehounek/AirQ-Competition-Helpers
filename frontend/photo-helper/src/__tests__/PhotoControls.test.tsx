import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, afterEach } from 'vitest';
import { useState } from 'react';
import { render, fireEvent, cleanup } from '@testing-library/react';
import { PhotoControls } from '../components/PhotoControls';
import { makeCanvasState } from './support/testHelpers';
import type { ApiPhoto } from '../types/api';

// PhotoControls is timer-free and speaks three channels: `onPreview` on
// every tick of a slider, `onCommit` once per interaction, `onUpdate` for the
// discrete actions. Which channel each control uses is the whole contract —
// a control that previews but never commits loses the edit, and one that
// commits per tick undoes the point of the change.
//
// The keyboard path is the deterministic pin: MUI's hidden range input handles
// ArrowLeft/Right itself and fires `onChange` + `onChangeCommitted` (except at
// the bounds, where it fires only the latter).

vi.mock('../contexts/I18nContext', () => ({
  useI18n: () => ({
    t: (key: string, params?: Record<string, unknown>) =>
      params ? `${key}:${JSON.stringify(params)}` : key,
  }),
}));

afterEach(() => cleanup());

type CanvasState = ApiPhoto['canvasState'];
type Delta = Partial<CanvasState>;

const CIRCLE = { x: 0, y: 0, radius: 30, color: 'red' as const, visible: true };

/**
 * Render PhotoControls the way the modal body does: a stateful owner that
 * folds previews (and immediate updates) back into the photo it hands down.
 * Without that, the component is frozen at its initial value and a repeated
 * "+" click could never produce 1, 2, 3.
 */
function renderControls(opts: { initial?: Delta; circleMode?: boolean; showOriginal?: boolean } = {}) {
  const onPreview = vi.fn();
  const onCommit = vi.fn();
  const onUpdate = vi.fn();
  const onApplyToAll = vi.fn();
  const onCircleMode = vi.fn();
  const onShowOriginal = vi.fn();

  function Harness() {
    const [canvasState, setCanvasState] = useState<CanvasState>(makeCanvasState(opts.initial));
    const apply = (delta: Delta) => setCanvasState(s => ({ ...s, ...delta }));
    return (
      <PhotoControls
        photo={{ canvasState }}
        onUpdate={(delta) => { onUpdate(delta); apply(delta); }}
        onPreview={(delta) => { onPreview(delta); apply(delta); }}
        onCommit={onCommit}
        showOriginal={opts.showOriginal ?? false}
        onShowOriginal={onShowOriginal}
        circleMode={opts.circleMode ?? false}
        onCircleMode={onCircleMode}
        onApplyToAll={onApplyToAll}
        onSyncLabelPositionToAll={vi.fn()}
      />
    );
  }

  const utils = render(<Harness />);
  return { ...utils, onPreview, onCommit, onUpdate, onApplyToAll, onCircleMode, onShowOriginal };
}

const ranges = (container: HTMLElement) =>
  [...container.querySelectorAll<HTMLInputElement>('input[type="range"]')];

/** Pick a slider by its numeric range, which is unique except for the two of white balance. */
function sliderByRange(container: HTMLElement, min: string, max: string): HTMLInputElement {
  const found = ranges(container).find(el => el.min === min && el.max === max);
  if (!found) throw new Error(`No slider with range ${min}..${max}`);
  return found;
}

/** The −/+ stepper buttons that flank a slider. */
function steppers(input: HTMLInputElement): { minus: HTMLElement; plus: HTMLElement } {
  const row = input.closest('.MuiSlider-root')?.parentElement;
  if (!row) throw new Error('Slider row not found');
  const buttons = [...row.querySelectorAll('button')];
  return { minus: buttons[0], plus: buttons[1] };
}

const buttonByText = (container: HTMLElement, text: string): HTMLElement => {
  const found = [...container.querySelectorAll('button')].find(b => b.textContent?.trim() === text);
  if (!found) throw new Error(`No button labelled "${text}"`);
  return found;
};

describe('PhotoControls — preview / commit / update channels', () => {
  it('a keyboard step previews then commits, and never writes through onUpdate', () => {
    const { container, onPreview, onCommit, onUpdate } = renderControls();
    const brightness = sliderByRange(container, '-100', '100');

    fireEvent.keyDown(brightness, { key: 'ArrowRight' });

    expect(onPreview).toHaveBeenCalledTimes(1);
    expect(onPreview).toHaveBeenCalledWith({ brightness: 1 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith({ brightness: 1 });
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('a keyboard step at the bound writes nothing (MUI still fires onChangeCommitted)', () => {
    const { container, onPreview, onCommit, onUpdate } = renderControls({ initial: { brightness: -100 } });
    const brightness = sliderByRange(container, '-100', '100');

    fireEvent.keyDown(brightness, { key: 'ArrowLeft' });

    expect(onPreview).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('a direct value change on the hidden input previews and then commits, once each', () => {
    // MUI treats a change on its hidden range input (assistive tech, or a
    // programmatic set) as a COMPLETE interaction: it fires onChange and
    // onChangeCommitted back to back. Pinned so the count can't silently
    // become two writes per keystroke.
    const { container, onPreview, onCommit, onUpdate } = renderControls();
    const brightness = sliderByRange(container, '-100', '100');

    fireEvent.change(brightness, { target: { value: '50' } });

    expect(onPreview).toHaveBeenCalledTimes(1);
    expect(onPreview).toHaveBeenCalledWith({ brightness: 50 });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit).toHaveBeenCalledWith({ brightness: 50 });
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('zoom commits after a keyboard step (the regression the early-out used to swallow)', () => {
    // Before the fix, `handleScaleChange` returned early when the incoming
    // value matched `photo.canvasState.scale` — which, after the preview had
    // already been applied, was ALWAYS true for the commit.
    const { container, onPreview, onCommit } = renderControls();
    const zoom = sliderByRange(container, '1', '3');

    fireEvent.keyDown(zoom, { key: 'ArrowRight' });

    expect(onPreview).toHaveBeenCalledTimes(1);
    expect(onPreview.mock.calls[0][0].scale).toBeCloseTo(1.05, 5);
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(onCommit.mock.calls[0][0].scale).toBeCloseTo(1.05, 5);
  });

  it('the + stepper previews and commits once per click', () => {
    const { container, onPreview, onCommit, onUpdate } = renderControls();
    const { plus } = steppers(sliderByRange(container, '-100', '100'));

    fireEvent.click(plus);
    fireEvent.click(plus);
    fireEvent.click(plus);

    expect(onPreview.mock.calls.map(c => c[0])).toEqual([
      { brightness: 1 }, { brightness: 2 }, { brightness: 3 },
    ]);
    expect(onCommit.mock.calls.map(c => c[0])).toEqual([
      { brightness: 1 }, { brightness: 2 }, { brightness: 3 },
    ]);
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('a quick-zoom preset commits immediately, and is a no-op at the current scale', () => {
    const { container, onUpdate, onCommit } = renderControls();

    fireEvent.click(buttonByText(container, '150%'));
    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith({ scale: 1.5 });
    expect(onCommit).not.toHaveBeenCalled();

    onUpdate.mockClear();
    // The harness applied scale 1.5; clicking 150% again changes nothing.
    fireEvent.click(buttonByText(container, '150%'));
    expect(onUpdate).not.toHaveBeenCalled();
  });

  it('"Reset this photo" commits the full default state through onUpdate', () => {
    const { container, onUpdate, onCommit } = renderControls();

    fireEvent.click(buttonByText(container, 'controls.resetPhoto'));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate.mock.calls[0][0]).toMatchObject({
      position: { x: 0, y: 0 },
      scale: 1.0,
      brightness: 0,
      contrast: 1,
      sharpness: 0,
      whiteBalance: { temperature: 0, tint: 0, auto: false },
      labelPosition: 'bottom-left',
      circle: null,
    });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('circle colour and removal are immediate delta updates', () => {
    const { container, onUpdate } = renderControls({ initial: { circle: CIRCLE } });

    fireEvent.click(buttonByText(container, 'controls.circleMode.white'));
    expect(onUpdate).toHaveBeenCalledWith({ circle: { ...CIRCLE, color: 'white' } });

    onUpdate.mockClear();
    fireEvent.click(buttonByText(container, 'controls.circleMode.removeCircle'));
    expect(onUpdate).toHaveBeenCalledWith({ circle: null });
  });

  it('the label corner is an immediate delta update', () => {
    const { getByRole, onUpdate, onCommit } = renderControls();

    fireEvent.click(getByRole('button', { name: 'controls.corner.top-left' }));

    expect(onUpdate).toHaveBeenCalledTimes(1);
    expect(onUpdate).toHaveBeenCalledWith({ labelPosition: 'top-left' });
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('has every slider once, each with a name for a screen reader', () => {
    const { container } = renderControls({ initial: { circle: CIRCLE } });
    expect(ranges(container).map(el => el.getAttribute('aria-label'))).toEqual([
      'controls.zoom', 'controls.brightness', 'controls.contrast', 'controls.sharpness',
      'controls.temperature', 'controls.tint', 'controls.circleMode.radius',
    ]);
  });

  it('every button has an icon', () => {
    const { container } = renderControls({ initial: { circle: CIRCLE } });
    // Except the row of zooms and the numbers to type over, which are values.
    const without = [...container.querySelectorAll('button')].filter(b => !b.querySelector('svg')).map(b => b.textContent);
    expect(without.filter(text => !/^[+-]?\d+%?$/.test(text!))).toEqual([]);
  });

  it('"use on all" hands over the value of its own slider', () => {
    const { container, onApplyToAll } = renderControls({ initial: { brightness: 40, contrast: 1.2 } });
    const buttons = [...container.querySelectorAll('button')].filter(b => b.textContent === 'controls.applyToAll');
    buttons.slice(0, 2).forEach(button => fireEvent.click(button));
    expect(onApplyToAll.mock.calls).toEqual([['brightness', 40], ['contrast', 1.2]]);
  });

  it('an edit made while the original is shown brings the edited photo back', () => {
    const { container, onShowOriginal } = renderControls({ showOriginal: true });
    fireEvent.keyDown(sliderByRange(container, '-100', '100'), { key: 'ArrowRight' });
    expect(onShowOriginal).toHaveBeenCalledWith(false);
  });

  it('the wheel does not change a value: the controls scroll', () => {
    const { container, onPreview, onCommit } = renderControls();
    fireEvent.wheel(sliderByRange(container, '-100', '100').closest('.MuiSlider-root')!, { deltaY: 100 });
    expect(onPreview).not.toHaveBeenCalled();
    expect(onCommit).not.toHaveBeenCalled();
  });

  it('a typed value is kept in range; Escape leaves the field and changes nothing', () => {
    const { container, onCommit } = renderControls();
    const value = () => container.querySelectorAll<HTMLButtonElement>('[data-testid="edit-value"]')[1];
    fireEvent.click(value());
    fireEvent.change(document.activeElement!, { target: { value: '250' } });
    fireEvent.keyDown(document.activeElement!, { key: 'Enter' });
    expect(onCommit).toHaveBeenLastCalledWith({ brightness: 100 });
    fireEvent.click(value());
    fireEvent.change(document.activeElement!, { target: { value: '5' } });
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(onCommit).toHaveBeenCalledTimes(1);
    expect(value()).toHaveTextContent('+100');
  });
});

describe('PhotoControls — pointer drag', () => {
  it('previews while dragging and commits once on release', () => {
    // jsdom has no layout, so the slider needs a box for MUI to map a client
    // X onto a value.
    const rect = { left: 0, top: 0, width: 100, height: 10, right: 100, bottom: 10, x: 0, y: 0, toJSON: () => ({}) };
    const spy = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(rect as DOMRect);
    try {
      const { container, onPreview, onCommit } = renderControls();
      const brightness = sliderByRange(container, '-100', '100');
      const root = brightness.closest('.MuiSlider-root')!;
      // jsdom has no pointer-capture implementation; mouse drags do not capture.
      Object.defineProperty(root, 'hasPointerCapture', { value: () => false });

      // MUI 9 sliders use Pointer Events for mouse, touch, and pen input.
      fireEvent.pointerDown(root, { clientX: 75, clientY: 5, buttons: 1, pointerId: 1, pointerType: 'mouse' });
      expect(onPreview).toHaveBeenCalled();
      expect(onCommit).not.toHaveBeenCalled();

      fireEvent.pointerUp(document, { clientX: 75, clientY: 5, pointerId: 1, pointerType: 'mouse' });
      expect(onCommit).toHaveBeenCalledTimes(1);
      expect(onCommit).toHaveBeenCalledWith({ brightness: 50 });
    } finally {
      spy.mockRestore();
    }
  });
});
