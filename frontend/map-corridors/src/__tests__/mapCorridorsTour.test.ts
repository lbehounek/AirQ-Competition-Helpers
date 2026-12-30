import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  buildTourSteps,
  shouldAutoStartTour,
  markTourSeen,
  scheduleAutoStartTour,
  ONBOARDING_KEY,
} from '../onboarding/mapCorridorsTour';
import en from '../locales/en.json';
import cs from '../locales/cs.json';

// Every app.tour.* key the feature references — not just buildTourSteps' steps,
// but also the driver button labels (startMapCorridorsTour). A missing key in either locale renders the raw key to users.
const ALL_TOUR_KEYS = [
  'app.tour.next', 'app.tour.prev', 'app.tour.done',
  'app.tour.welcome.title', 'app.tour.welcome.body',
  'app.tour.draw.title', 'app.tour.draw.body',
  'app.tour.import.title', 'app.tour.import.body',
  'app.tour.nogps.title', 'app.tour.nogps.body',
  'app.tour.categorize.title', 'app.tour.categorize.body',
  'app.tour.labels.title', 'app.tour.labels.body',
  'app.tour.compare.title', 'app.tour.compare.body',
  'app.tour.split.title', 'app.tour.split.body',
  'app.tour.maptools.title', 'app.tour.maptools.body',
  'app.tour.keyboard.title', 'app.tour.keyboard.body',
  'app.tour.send.title', 'app.tour.send.body',
  'app.tour.help.title', 'app.tour.help.body',
];

// Echo translator: returns the key so we can assert which keys the steps use,
// and a real-locale lookup to assert every key the tour references exists.
const echo = (k: string) => k;

function lookup(dict: Record<string, unknown>) {
  return (key: string): string => {
    const v = key.split('.').reduce<unknown>((o, part) => (o as Record<string, unknown>)?.[part], dict);
    if (typeof v !== 'string') throw new Error(`missing i18n key: ${key}`);
    return v;
  };
}

describe('buildTourSteps', () => {
  it('produces the ordered steps with the expected element anchors', () => {
    const steps = buildTourSteps(echo);
    expect(steps).toHaveLength(12);
    // Anchored steps target stable [data-tour] selectors present at load.
    expect(steps[1].element).toBe('[data-tour="draw"]');
    expect(steps[2].element).toBe('[data-tour="import"]');
    expect(steps[10].element).toBe('[data-tour="send"]');
    expect(steps[11].element).toBe('[data-tour="help"]');
    // The detailed/data-dependent steps are centered (no element).
    for (const i of [0, 3, 4, 5, 6, 7, 8, 9]) {
      expect(steps[i].element, `step ${i} should be centered`).toBeUndefined();
    }
  })

  it('teaches the keyboard controls (they exist but nothing else surfaces them)', () => {
    const steps = buildTourSteps(echo);
    expect(steps[9].popover?.title).toBe('app.tour.keyboard.title');
  })

  it('numbers the visible steps consecutively in both locales', () => {
    // A renumbering slip ("7." twice, or a skipped "8.") is invisible in code
    // review but glaring to the user stepping through the tour.
    for (const dict of [en, cs]) {
      const numbers = buildTourSteps(lookup(dict))
        .map(s => /^(\d+)\./.exec(s.popover?.title ?? '')?.[1])
        .filter((n): n is string => n !== undefined)
        .map(Number);
      expect(numbers).toEqual(Array.from({ length: numbers.length }, (_, i) => i + 1));
    }
  });

  it('every key the tour references resolves in EN', () => {
    expect(() => buildTourSteps(lookup(en))).not.toThrow();
  });

  it('every key the tour references resolves in CS (parity)', () => {
    expect(() => buildTourSteps(lookup(cs))).not.toThrow();
  });
});

describe('i18n parity — ALL tour keys (steps + buttons)', () => {
  it.each(['en', 'cs'])('every tour key resolves in %s', (loc) => {
    const dict = loc === 'en' ? en : cs;
    const get = lookup(dict);
    for (const key of ALL_TOUR_KEYS) {
      expect(() => get(key), `missing ${key} in ${loc}`).not.toThrow();
    }
  });
});

describe('scheduleAutoStartTour', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
    vi.useFakeTimers();
  });
  afterEach(() => vi.useRealTimers());

  it('fires once after the delay AND marks seen only when it fires', () => {
    const run = vi.fn();
    expect(window.localStorage.getItem(ONBOARDING_KEY)).toBeNull();
    const cleanup = scheduleAutoStartTour(run, 600);
    // Not marked or run before the timer fires.
    expect(run).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(ONBOARDING_KEY)).toBeNull();
    vi.advanceTimersByTime(600);
    expect(run).toHaveBeenCalledTimes(1);
    expect(window.localStorage.getItem(ONBOARDING_KEY)).not.toBeNull();
    cleanup();
  });

  it('does nothing when the tour was already seen', () => {
    markTourSeen();
    const run = vi.fn();
    scheduleAutoStartTour(run, 600);
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
  });

  it('cleanup before the timer fires cancels it AND leaves "seen" unset (will show next time)', () => {
    const run = vi.fn();
    const cleanup = scheduleAutoStartTour(run, 600);
    cleanup();
    vi.advanceTimersByTime(1000);
    expect(run).not.toHaveBeenCalled();
    expect(window.localStorage.getItem(ONBOARDING_KEY)).toBeNull();
    expect(shouldAutoStartTour()).toBe(true);
  });
});

describe('first-run gate', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.restoreAllMocks();
  });

  it('auto-starts when the flag is unset, then never again after markTourSeen', () => {
    expect(shouldAutoStartTour()).toBe(true);
    markTourSeen();
    expect(shouldAutoStartTour()).toBe(false);
    expect(window.localStorage.getItem(ONBOARDING_KEY)).not.toBeNull();
  });

  it('does not auto-start (and does not throw) when storage is unavailable', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    expect(shouldAutoStartTour()).toBe(false);
  });
});
