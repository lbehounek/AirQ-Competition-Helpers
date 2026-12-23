import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { countBucket, reportTour, saveFailureReporter, secondsBucket, track, trackOnce } from '../src/index';

/** The sender the page script would leave on the window. */
type WithSender = Window & { _t?: { send: (...args: unknown[]) => void } };
const page = window as unknown as WithSender;

afterEach(() => { delete page._t; });

describe('track', () => {
  it('does nothing when the page has no sender (desktop, development, blocked script)', () => {
    expect(() => track('competition_selected')).not.toThrow();
    expect(() => track('marker_added', { kind: 'photo' })).not.toThrow();
  });

  it('hands the event over unchanged', () => {
    const send = vi.fn();
    page._t = { send };
    track('route_imported', { format: 'kml', warnings: '0' });
    track('competition_selected');
    expect(send.mock.calls).toEqual([['route_imported', { format: 'kml', warnings: '0' }], ['competition_selected', undefined]]);
  });

  it('never throws, whatever the sender does', () => {
    page._t = { send: () => { throw new Error('blocked'); } };
    expect(() => track('competition_selected')).not.toThrow();
    (page as unknown as { _t: unknown })._t = { send: 'not a function' };
    expect(() => track('competition_selected')).not.toThrow();
    // A page element with id="_t" is reachable as window._t as well.
    (page as unknown as { _t: unknown })._t = document.createElement('div');
    expect(() => track('competition_selected')).not.toThrow();
  });

  it('accepts only the closed list of events and values', () => {
    const name: string = 'Plasy 2026';
    // Compile-time checks: `tsc` fails when one of these lines becomes valid.
    // @ts-expect-error unknown event
    track('something_new');
    // @ts-expect-error free text as a value
    track('marker_added', { kind: name });
    // @ts-expect-error an exact number instead of a bucket
    track('cleanup_offered', { count: 37 });
    // @ts-expect-error an unknown key
    track('marker_added', { kind: 'photo', name });
    // @ts-expect-error data missing
    track('marker_added');
    // @ts-expect-error data on an event without any
    track('competition_selected', { name });
    expect(name).toBeTruthy();
  });
});

describe('trackOnce', () => {
  it('reports the same thing once per page, different data separately', () => {
    const send = vi.fn();
    page._t = { send };
    trackOnce('marker_added', { kind: 'photo' });
    trackOnce('marker_added', { kind: 'photo' });
    trackOnce('marker_added', { kind: 'ground' });
    expect(send.mock.calls.map(([, data]) => data)).toEqual([{ kind: 'photo' }, { kind: 'ground' }]);
  });
});

describe('buckets', () => {
  it.each([
    [0, '0'], [-3, '0'], [NaN, '0'], [1, '1'], [2, '2-5'], [5, '2-5'], [6, '6-10'], [10, '6-10'],
    [11, '11-20'], [20, '11-20'], [21, '21+'], [Infinity, '21+'],
  ])('count %s is %s', (count, bucket) => {
    expect(countBucket(count)).toBe(bucket);
  });
  it.each([
    [0, '0-2'], [2999, '0-2'], [NaN, '0-2'], [3000, '3-10'], [10_999, '3-10'], [11_000, '11-30'],
    [30_999, '11-30'], [31_000, '31-60'], [60_999, '31-60'], [61_000, '61+'],
  ])('%s ms is %s seconds', (ms, bucket) => {
    expect(secondsBucket(ms)).toBe(bucket);
  });
});

describe('saveFailureReporter', () => {
  it('reports each outage once and its end once, and nothing when all is well', () => {
    const send = vi.fn();
    page._t = { send };
    const report = saveFailureReporter();
    [false, true, true, false, false].forEach((isFailing) => report(isFailing));
    expect(send.mock.calls.map(([name]) => name)).toEqual(['save_failed', 'save_recovered']);
    report(true);
    expect(send).toHaveBeenLastCalledWith('save_failed', undefined);
  });
  it('takes no other work for a recovery (review of 2026-12-24)', () => {
    const send = vi.fn();
    page._t = { send };
    const report = saveFailureReporter();
    report(true, 'a');
    report(false, 'b'); // `a` was deleted with its unsaved photos
    report(false, 'a');
    expect(send.mock.calls.map(([name]) => name)).toEqual(['save_failed']);
    report(true, 'b');
    report(false, 'b');
    expect(send.mock.calls).toEqual([['save_failed', undefined], ['save_failed', undefined], ['save_recovered', undefined]]);
  });
});

describe('reportTour', () => {
  const send = vi.fn();
  beforeEach(() => {
    send.mockClear();
    page._t = { send };
  });

  it('is finished once the last step was shown, also after going back', () => {
    const tour = reportTour('main', 'auto', 3);
    [0, 1, 2, 1].forEach(tour.shown);
    tour.closed();
    expect(send.mock.calls).toEqual([['tour_started', { tour: 'main', start: 'auto' }], ['tour_finished', { tour: 'main' }]]);
  });
  it('is skipped otherwise, with how much had been seen', () => {
    const tour = reportTour('editor', 'manual', 12);
    [0, 1, 2, undefined].forEach(tour.shown);
    tour.closed();
    expect(send).toHaveBeenLastCalledWith('tour_skipped', { tour: 'editor', seen: '2-5' });
  });
});
