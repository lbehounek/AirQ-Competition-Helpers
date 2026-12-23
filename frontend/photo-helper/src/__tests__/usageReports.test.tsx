import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, renderHook } from '@testing-library/react';
import { useEditReport } from '../hooks/useEditReport';
import type { ApiPhoto } from '../types/api';
import { editedTools, reportAppliedToAll, reportPdfExport, reportPhotosAdded, reportStartFailure } from '../usageReports';
import { DEFAULT_CANVAS_STATE } from '../utils/canvasStatePatch';

const send = vi.fn();
const page = window as unknown as { _t?: { send: typeof send } };

beforeEach(() => {
  send.mockClear();
  page._t = { send };
});
afterEach(() => {
  cleanup();
  delete page._t;
});

/** A photo with this stored edit; its file name must never be reported. */
const photo = (id: string, canvasState = DEFAULT_CANVAS_STATE) =>
  ({ id, filename: `secret-${id}.jpg`, canvasState }) as unknown as ApiPhoto;

describe('editedTools', () => {
  const before = DEFAULT_CANVAS_STATE;

  it('finds the changed value inside a full state', () => {
    expect(editedTools(before, { ...before, brightness: before.brightness + 5 })).toEqual(['brightness']);
    expect(editedTools(before, { ...before })).toEqual([]);
  });
  it('does not call filling in a field of an old photo an edit', () => {
    expect(editedTools({ scale: before.scale }, { ...before })).toEqual([]);
    expect(editedTools({ ...before, circle: undefined }, { circle: null })).toEqual([]);
  });
  it('reports a zoom without the shift that comes with it, and a plain move as a move', () => {
    const position = { x: before.position.x + 10, y: before.position.y };
    expect(editedTools(before, { scale: before.scale + 1, position })).toEqual(['zoom']);
    expect(editedTools(before, { ...before, position })).toEqual(['position']);
  });
  it('uses the names of the catalogue', () => {
    expect(editedTools(before, { whiteBalance: { temperature: 9, tint: 0, auto: false } })).toEqual(['white_balance']);
    const other = before.labelPosition === 'top-left' ? 'bottom-right' : 'top-left';
    expect(editedTools(before, { labelPosition: other } as Partial<typeof before>)).toEqual(['label_position']);
  });
});

describe('useEditReport', () => {
  it('reports a tool once per photo, however many times the slider commits', () => {
    const { result, rerender } = renderHook(({ p }) => useEditReport(p), { initialProps: { p: photo('a') } });
    act(() => {
      result.current('a', { brightness: 5 });
      result.current('a', { brightness: 9 });
      result.current('a', { contrast: DEFAULT_CANVAS_STATE.contrast + 1 });
    });
    rerender({ p: photo('b') });
    act(() => result.current('b', { brightness: 5 }));
    expect(send.mock.calls).toEqual([
      ['photo_edited', { tool: 'brightness' }],
      ['photo_edited', { tool: 'contrast' }],
      ['photo_edited', { tool: 'brightness' }],
    ]);
  });
  it('compares a late commit with the photo it belongs to', () => {
    const { result, rerender } = renderHook(({ p }) => useEditReport(p), { initialProps: { p: photo('a') } });
    const edited = { ...DEFAULT_CANVAS_STATE, brightness: 7 };
    rerender({ p: photo('b', edited) });
    // Equal to photo b's state, but a change of photo a.
    act(() => result.current('a', { brightness: 7 }));
    expect(send).toHaveBeenCalledTimes(1);
  });
});

describe('reports', () => {
  it('describe a PDF by ranges, counting only sheets that are printed', () => {
    const report = reportPdfExport({ mode: 'turningpoint', layout: 'portrait', ratioId: '3:2', sheets: [9, 0] });
    report.finished();
    expect(send.mock.calls).toEqual([
      ['pdf_export_started', { mode: 'turning', layout: 'portrait', format: 'three_two', sets: '1', photos: '6-10' }],
      ['pdf_export_finished', { sets: '1', photos: '6-10', seconds: '0-2' }],
    ]);
  });
  it('say nothing when every added photo was a duplicate', () => {
    reportPhotosAdded('paste', 0, 'tray');
    expect(send).not.toHaveBeenCalled();
  });
  it('translate internal names to those of the catalogue', () => {
    reportStartFailure('not-found');
    reportAppliedToAll('whiteBalance.tint');
    reportAppliedToAll('labelPosition');
    expect(send.mock.calls.map(([, data]) => data)).toEqual([
      { kind: 'not_found' }, { tool: 'white_balance' }, { tool: 'label_position' },
    ]);
  });
});
