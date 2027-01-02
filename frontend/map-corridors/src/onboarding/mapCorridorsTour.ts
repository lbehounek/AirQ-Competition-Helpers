// The guided tour of the photo map, built on driver.js (MIT, framework-agnostic). Every step
// points at something that is on the screen now, so a new competition has a short one, and
// the photos are explained when there are some. The twelve steps before were mostly about
// things nobody saw, and in the words of a mouse also on a phone (2026-12-31).

import { tourProgressText, type ShellLocale } from '@airq/shared-shell/texts';
import { reportTour, type TourStart } from '@airq/shared-usage';
import type { Config, Driver, DriveStep } from 'driver.js';
// The stylesheet stays EAGER (≈3 kB): keeping it in `index-*.css` avoids a
// runtime <style> injection from an async chunk under Electron's `app://`.
import 'driver.js/dist/driver.css';
import './tourTouch.css';

/** Bumped if the tour changes materially → re-shows once for returning users.
 *  v2: added the keyboard-navigation step (client asked for the map rotation
 *  controls twice — they were shipped but nothing in the app taught them).
 *  v3: drawing the course (2026-12-30). */
export const ONBOARDING_KEY = 'airq.mapCorridors.onboarding.v3';

type T = (key: string, params?: Record<string, string | number>) => string;

/** The steps in their order, by the `data-tour` of what each points at. */
const STEPS: readonly { key: string; side: 'top' | 'bottom' | 'left'; align: 'start' | 'end'; hasTouchText?: boolean; isMouseOnly?: boolean }[] = [
  { key: 'draw', side: 'bottom', align: 'start', hasTouchText: true },
  { key: 'import', side: 'bottom', align: 'start', hasTouchText: true },
  { key: 'nogps', side: 'top', align: 'start', hasTouchText: true },
  { key: 'photos', side: 'left', align: 'start', hasTouchText: true },
  // Only a competition of ultralights has it on the screen.
  { key: 'checks', side: 'bottom', align: 'end' },
  { key: 'send', side: 'left', align: 'end' },
  { key: 'results', side: 'bottom', align: 'end' },
  { key: 'keyboard', side: 'top', align: 'start', isMouseOnly: true },
  { key: 'help', side: 'bottom', align: 'end' },
];

/** Whether something with this `data-tour` can be seen, or scrolled to, now. */
const isInPage = (key: string): boolean => {
  const element = document.querySelector(`[data-tour="${key}"]`);
  return element !== null && element.getClientRects().length > 0;
};

/** The first steps are for everybody; the others only when their part is on the screen. */
export function buildTourSteps(t: T, { isTouch, isOnScreen }: { isTouch: boolean; isOnScreen: (key: string) => boolean }): DriveStep[] {
  return STEPS
    // The keyboard moves the map wherever the focus is, so there is nothing to point at.
    .filter(({ key, isMouseOnly }) => (isMouseOnly ? !isTouch : isOnScreen(key)))
    .map(({ key, side, align, hasTouchText, isMouseOnly }) => ({
      ...(!isMouseOnly && { element: `[data-tour="${key}"]` }),
      popover: { title: t(`app.tour.${key}.title`), description: t(`app.tour.${key}.${isTouch && hasTouchText ? 'bodyTouch' : 'body'}`), side, align },
    }));
}

/**
 * driver.js's `driver` factory, injected into {@link runMapCorridorsTour} so
 * the tour is unit-testable with a fake and so this module never imports
 * driver.js statically. (Same pattern as photo-helper's photoHelperTour.ts.)
 */
export type DriverFactory = (options?: Config) => Driver;

/** Load driver.js (≈26 kB) on demand — one `import()` → one async chunk. */
export const loadDriver = (): Promise<DriverFactory> => import('driver.js').then((m) => m.driver);

/**
 * Swallow-and-log a tour start failure. A tour is started from an onClick or a
 * timer, where a rejected promise would be an unhandled rejection: the tour is
 * an optional nicety, so a missing chunk (web build, tab open across a deploy)
 * must never break the click that triggered it.
 */
export const onTourFailure = (err: unknown): void => {
  console.error(
    '[onboarding] tour failed to start — on the web build a new version was probably deployed; reload the page',
    err,
  );
};

/**
 * Run the guided tour with an already-loaded driver factory; returns the live
 * `Driver` (so a caller/test can inspect or destroy it). Pure with respect to
 * module state — everything it needs is an argument.
 */
export function runMapCorridorsTour(
  driver: DriverFactory, t: T, locale: ShellLocale, start: TourStart = 'manual',
): Driver {
  const steps = buildTourSteps(t, { isTouch: window.matchMedia?.('(pointer: coarse)').matches ?? false, isOnScreen: isInPage });
  return runTour(driver, { tour: 'main', steps, t, locale, start, popoverClass: 'airq-tour' });
}

/** Show the steps of a tour with the buttons, the progress and the reports every tour of this app has. */
export function runTour(
  driver: DriverFactory,
  { tour, steps, t, locale, start, ...look }: { tour: Parameters<typeof reportTour>[0]; steps: DriveStep[]; t: T; locale: ShellLocale; start: TourStart } & Pick<Config, 'popoverClass'>,
): Driver {
  const report = reportTour(tour, start, steps.length);
  const d: Driver = driver({
    ...look,
    showProgress: true,
    // Without it driver.js says "1 of 11" in the Czech app too (2026-12-28).
    progressText: tourProgressText(locale),
    allowClose: true,
    overlayOpacity: 0.6,
    nextBtnText: t('app.tour.next'),
    prevBtnText: t('app.tour.prev'),
    doneBtnText: t('app.tour.done'),
    onHighlightStarted: () => report.shown(d.getActiveIndex()),
    onDestroyed: () => report.closed(),
    steps,
  });
  d.drive();
  return d;
}

/**
 * Start the guided tour now (used by the Help button and the first-run offer). Thin lazy
 * wrapper around {@link runMapCorridorsTour}: driver.js is fetched on demand,
 * so the popover appears once the chunk resolves (ms from disk/cache) instead
 * of synchronously, and a load failure is logged rather than thrown.
 */
export function startMapCorridorsTour(t: T, locale: ShellLocale, start: TourStart = 'manual'): void {
  void loadDriver()
    .then((driver) => {
      runMapCorridorsTour(driver, t, locale, start);
    })
    .catch(onTourFailure);
}

/** True if the first-run tour hasn't been offered yet (defaults to "show" on any
 *  storage error, but never throws). */
export function shouldAutoStartTour(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_KEY) === null;
  } catch {
    return false; // storage unavailable → don't nag
  }
}

/** Mark the first-run tour as offered so it won't be offered again. */
export function markTourSeen(): void {
  try {
    window.localStorage.setItem(ONBOARDING_KEY, new Date().toISOString());
  } catch {
    /* best-effort */
  }
}

/**
 * Schedule the first-run tour and return a cleanup. Since 2026-12-28 the app only
 * OFFERS the tour from `run`, it no longer starts by itself. Two correctness rules
 * baked in (PR #109 review):
 *  - "Seen" is marked only when `run` ACTUALLY fires (inside the timer), not
 *    eagerly — so an unmount/cleanup before it fires doesn't permanently mark
 *    the user as onboarded without ever offering the tour.
 *  - The gate is read once at schedule time; callers must run this in a
 *    mount-once effect (stable deps) so a re-render can't cancel-then-skip it.
 * `run` is injected so the
 * scheduling/marking logic is unit-testable with fake timers.
 */
export function scheduleAutoStartTour(run: () => void, delayMs = 600): () => void {
  if (!shouldAutoStartTour()) return () => {};
  const id = window.setTimeout(() => {
    markTourSeen();
    run();
  }, delayMs);
  return () => window.clearTimeout(id);
}
