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

const EVERYTHING = { isTouch: false, isOnScreen: () => true };
const anchorsOf = (options: Parameters<typeof buildTourSteps>[1]) => buildTourSteps(echo, options).map(({ element }) => element);

describe('buildTourSteps', () => {
  it('has a step for each part of the page, in the order of the work', () => {
    expect(anchorsOf(EVERYTHING)).toEqual([
      '[data-tour="draw"]', '[data-tour="import"]', '[data-tour="nogps"]', '[data-tour="photos"]',
      '[data-tour="checks"]', // only a competition of ultralights has it on the screen
      '[data-tour="send"]', '[data-tour="results"]',
      undefined, // the keyboard belongs to the whole map
      '[data-tour="help"]',
    ]);
  });

  // Twelve steps, most of them about nothing on the screen (2026-12-31).
  it('leaves out what is not on the screen', () => {
    const isNewCompetition = (key: string) => ['draw', 'import', 'results', 'help'].includes(key);
    expect(anchorsOf({ isTouch: true, isOnScreen: isNewCompetition })).toEqual(['draw', 'import', 'results', 'help'].map((key) => `[data-tour="${key}"]`));
  });

  // "Klikněte", "Ctrl", "dvojklikem" and the keys on a phone (2026-12-31).
  it('speaks to a finger on a touch screen', () => {
    for (const [dict, mouse] of [[cs, /klik|Ctrl|kláves|přetáh/i], [en, /click|Ctrl|key|drag/i]] as const) {
      const texts = buildTourSteps(lookup(dict), { ...EVERYTHING, isTouch: true }).map(({ popover }) => popover?.description).join(' ');
      expect(texts).not.toMatch(mouse);
    }
    expect(anchorsOf({ ...EVERYTHING, isTouch: true })).not.toContain(undefined);
  });

  it.each([['en', en], ['cs', cs]] as const)('has all its texts in %s', (_, dict) => {
    const t = lookup(dict);
    for (const isTouch of [true, false]) expect(() => buildTourSteps(t, { ...EVERYTHING, isTouch })).not.toThrow();
    for (const button of ['next', 'prev', 'done']) expect(() => t(`app.tour.${button}`)).not.toThrow();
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
