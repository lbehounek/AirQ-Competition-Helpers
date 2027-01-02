// First-run guided tour for Photo Helper (the editor), built on driver.js
// (MIT, framework-agnostic). Mirrors the Map Corridors tour: element-anchored
// steps where the target exists at load (export, help), centered explanatory
// steps for the sets / editing / tray which depend on the user's data — so the
// tour works on a brand-new empty session. See mapCorridorsTour.ts.

import type { PointNames } from '../utils/pointWords';
import { tourProgressText, type ShellLocale } from '@airq/shared-shell/texts';
import { reportTour, type TourStart } from '@airq/shared-usage';
import type { Config, Driver, DriveStep } from 'driver.js';
// The stylesheet stays EAGER (≈3 kB): keeping it in `index-*.css` avoids a
// runtime <style> injection from an async chunk under Electron's `app://`.
import 'driver.js/dist/driver.css';

/** Bumped if the tour changes materially → re-shows once for returning users. */
export const ONBOARDING_KEY = 'airq.photoHelper.onboarding.v1';

type T = (key: string, params?: Record<string, string | number>) => string;

/** What the points are called where nobody says otherwise, see `pointWordsOf`. */
const STORED_NAMES: PointNames = { sp: 'SP', tp: 'TP', fp: 'FP' };

/**
 * Build the ordered tour steps from the i18n translator. The "answer sheets"
 * step is discipline-aware: rally has two sheets (Set 1 / Set 2), precision has
 * a single sheet — so the editor's tour must not promise two sets in precision.
 * Pure + exported so the step set is unit-testable without a DOM.
 */
export function buildTourSteps(t: T, isPrecision = false, names: PointNames = STORED_NAMES): DriveStep[] {
  const centered = (key: string): DriveStep => ({
    popover: { title: t(`tour.${key}.title`), description: t(`tour.${key}.body`, names) },
  });
  return [
    // Basics first (most important), then the detailed editor features.
    centered('welcome'),
    {
      // Discipline-aware: rally has Set 1 / Set 2; precision a single sheet.
      popover: {
        title: t(isPrecision ? 'tour.sets.titlePrecision' : 'tour.sets.title'),
        description: t(isPrecision ? 'tour.sets.bodyPrecision' : 'tour.sets.body'),
      },
    },
    {
      // Anchored on the real layout selector — "where exactly to change the sheet layout".
      element: '[data-tour="layout"]',
      // Discipline-aware as well: precision turning points end at nine photos.
      popover: { title: t('tour.layout.title'), description: t(isPrecision ? 'tour.layout.bodyPrecision' : 'tour.layout.body'), side: 'bottom', align: 'start' },
    },
    centered('edit'),         // intro — the editor opens automatically next
    {
      // The tour opens the modal here (see startPhotoHelperTour) and highlights
      // the real photo, then the controls. Reuses the in-modal tour's copy.
      element: '[data-tour="editor-photo"]',
      popover: { title: t('tour.editorTour.photo.title'), description: t('tour.editorTour.photo.body'), side: 'right', align: 'center' },
    },
    {
      element: '[data-tour="editor"]',
      popover: { title: t('tour.editorTour.controls.title'), description: t('tour.editorTour.controls.body') },
    },
    centered('labels'),       // label numbering + position
    {
      // Anchored on the real candidate tray (at the top of the page).
      element: '[data-tour="tray"]',
      popover: { title: t('tour.tray.title'), description: t('tour.tray.body'), side: 'bottom', align: 'start' },
    },
    centered('placeholder'),  // "Insert no photo" for a missing turning point
    {
      element: '[data-tour="export"]',
      popover: {
        title: t('tour.export.title'),
        description: t('tour.export.body'),
        side: 'bottom',
        align: 'end',
      },
    },
    {
      element: '[data-tour="help"]',
      popover: {
        title: t('tour.help.title'),
        description: t('tour.help.body'),
        side: 'bottom',
        align: 'end',
      },
    },
  ];
}

/**
 * The tour of an editor without photos: load, kind of photos, sheets, PDF. All of it is on
 * the screen. Of the long tour, eight steps out of eleven had nothing to point at there,
 * and one promised to open a photo which was not there (2026-12-31).
 */
export function buildEmptyTourSteps(t: T): DriveStep[] {
  const step = (key: string, anchor: string, align: 'start' | 'end' = 'start'): DriveStep => ({
    element: `[data-tour="${anchor}"]`,
    popover: { title: t(`tour.empty.${key}.title`), description: t(`tour.empty.${key}.body`), side: 'bottom', align },
  });
  return [step('load', 'import'), step('mode', 'mode'), step('sheets', 'sheets'), step('pdf', 'export', 'end')];
}

/**
 * Steps for the in-modal editor tour — runs WHILE the editing modal is open
 * (launched from the modal's "?"), so it anchors on the real, visible editor
 * elements. Pure + exported for tests.
 */
export function buildEditorTourSteps(t: T): DriveStep[] {
  return [
    {
      element: '[data-tour="editor-photo"]',
      popover: {
        title: t('tour.editorTour.photo.title'),
        description: t('tour.editorTour.photo.body'),
        side: 'right',
        align: 'center',
      },
    },
    {
      element: '[data-tour="editor"]',
      popover: {
        title: t('tour.editorTour.controls.title'),
        description: t('tour.editorTour.controls.body'),
      },
    },
    {
      element: '[data-tour="editor-help"]',
      popover: {
        title: t('tour.editorTour.replay.title'),
        description: t('tour.editorTour.replay.body'),
        side: 'bottom',
        align: 'end',
      },
    },
  ];
}

/**
 * driver.js's `driver` factory, injected into the `run*Tour` functions so the
 * tour choreography is unit-testable with a fake and so this module never
 * imports driver.js statically.
 */
export type DriverFactory = (options?: Config) => Driver;

/** Load driver.js (≈26 kB) on demand — one `import()` → one async chunk. */
const loadDriver = (): Promise<DriverFactory> => import('driver.js').then((m) => m.driver);

/**
 * Swallow-and-log a tour start failure. A tour is started from an onClick or a
 * timer, where a rejected promise would be an unhandled rejection: the tour is
 * an optional nicety, so a missing chunk (web build, tab open across a deploy)
 * must never break the click that triggered it.
 */
const onTourFailure = (err: unknown): void => {
  console.error(
    '[onboarding] tour failed to start — on the web build a new version was probably deployed; reload the page',
    err,
  );
};

/**
 * Run the in-modal editor tour with an already-loaded driver factory.
 * Returns the live `Driver` (so a caller/test can inspect or destroy it).
 * Pure with respect to module state — everything it needs is an argument.
 */
export function runEditorModalTour(driver: DriverFactory, t: T, locale: ShellLocale): Driver {
  const steps = buildEditorTourSteps(t);
  // Opened only by the "?" inside the editor, never by itself.
  const report = reportTour('editor', 'manual', steps.length);
  const d: Driver = driver({
    showProgress: true,
    // Without it driver.js prints its English "1 of 11" in the Czech app.
    progressText: tourProgressText(locale),
    allowClose: true,
    overlayOpacity: 0.6,
    nextBtnText: t('tour.next'),
    prevBtnText: t('tour.prev'),
    doneBtnText: t('tour.done'),
    onHighlightStarted: () => report.shown(d.getActiveIndex()),
    onDestroyed: () => report.closed(),
    steps,
  });
  d.drive();
  return d;
}

/** Launch the in-modal editor tour (the modal's "?" button). Loads driver.js
 *  lazily, so the popover appears once the chunk resolves (ms from disk/cache)
 *  rather than synchronously; failures are logged, never thrown. */
export function startEditorModalTour(t: T, locale: ShellLocale): void {
  void loadDriver()
    .then((driver) => {
      runEditorModalTour(driver, t, locale);
    })
    .catch(onTourFailure);
}

export interface PhotoHelperTourOpts {
  /** No photo anywhere: the short tour. */
  isEmpty?: boolean;
  isPrecision?: boolean;
  /** What points are called in this competition; SP, TP and FP by default. */
  names?: PointNames;
  /** What started it: the offer on the first visit, or the Help button (default). */
  start?: TourStart;
  /** Language of the "3 of 11" counter; the other texts come through `t`. */
  locale?: ShellLocale;
  /** Open the first available photo's editor modal; returns false if none. */
  openEditor?: () => boolean;
  /** Dismiss the editor modal. */
  closeEditor?: () => void;
}

/**
 * Run the guided tour with an already-loaded driver factory; returns the live
 * `Driver`. When `openEditor`/`closeEditor` are provided, the tour OPENS the
 * editing modal as it reaches the editor section (so its controls are
 * highlighted on a real photo) and closes it when leaving — driven through the
 * global `onNextClick` so no per-step hooks are needed. If no photo can be
 * opened, the editor steps fall back to centered popovers.
 *
 * `opts` accepts a bare boolean for back-compat (the old `isPrecision` arg).
 */
export function runPhotoHelperTour(
  driver: DriverFactory,
  t: T,
  opts: PhotoHelperTourOpts | boolean = {},
): Driver {
  // Back-compat: a bare boolean was the old `isPrecision` arg.
  const o: PhotoHelperTourOpts = typeof opts === 'boolean' ? { isPrecision: opts } : opts;
  const { isPrecision = false, names, isEmpty = false, start = 'manual', locale = 'cz', openEditor, closeEditor } = o;
  const steps = isEmpty ? buildEmptyTourSteps(t) : buildTourSteps(t, isPrecision, names);
  const report = reportTour('main', start, steps.length);
  const photoIdx = steps.findIndex((s) => s.element === '[data-tour="editor-photo"]');
  const controlsIdx = steps.findIndex((s) => s.element === '[data-tour="editor"]');

  let d: Driver;
  d = driver({
    showProgress: true,
    // Without it driver.js prints its English "1 of 11" in the Czech app.
    progressText: tourProgressText(locale),
    allowClose: true,
    overlayOpacity: 0.6,
    nextBtnText: t('tour.next'),
    prevBtnText: t('tour.prev'),
    doneBtnText: t('tour.done'),
    onHighlightStarted: () => report.shown(d.getActiveIndex()),
    onDestroyed: () => {
      report.closed();
      closeEditor?.();
    },
    onNextClick: () => {
      const i = d.getActiveIndex() ?? -1;
      // Entering the editor section → open the modal, let it render, then advance.
      if (openEditor && photoIdx > 0 && i === photoIdx - 1) {
        const opened = openEditor();
        window.setTimeout(() => d.moveNext(), opened ? 450 : 0);
        return;
      }
      // Leaving the editor section → close the modal, then advance.
      if (closeEditor && controlsIdx >= 0 && i === controlsIdx) {
        closeEditor();
        window.setTimeout(() => d.moveNext(), 80);
        return;
      }
      d.moveNext();
    },
    steps,
  });
  d.drive();
  return d;
}

/**
 * Start the guided tour (Help button / first-run). Thin lazy wrapper around
 * {@link runPhotoHelperTour}: loads driver.js on demand and logs — never
 * throws — if the chunk cannot be fetched. Returns immediately (`void`), so
 * the popover appears one microtask-plus-fetch later than it used to.
 */
export function startPhotoHelperTour(t: T, opts: PhotoHelperTourOpts | boolean = {}): void {
  void loadDriver()
    .then((driver) => {
      runPhotoHelperTour(driver, t, opts);
    })
    .catch(onTourFailure);
}

/** True if the tour hasn't been offered yet (never throws). */
export function shouldAutoStartTour(): boolean {
  try {
    return window.localStorage.getItem(ONBOARDING_KEY) === null;
  } catch {
    return false;
  }
}

/** Mark the tour as offered (or started) so it is not offered again. */
export function markTourSeen(): void {
  try {
    window.localStorage.setItem(ONBOARDING_KEY, new Date().toISOString());
  } catch {
    /* best-effort */
  }
}

/**
 * Schedule `run` for the first visit and return a cleanup. Since 2026-12-28 the
 * caller only OFFERS the tour there; it never starts by itself. "Seen" is marked
 * only when `run` ACTUALLY fires (inside the timer), and the gate is read once at
 * schedule time — callers must run this in a mount-once effect. (Same contract
 * as Map Corridors; see its review note about the [t]-identity re-render bug.)
 */
export function scheduleAutoStartTour(run: () => void, delayMs = 600): () => void {
  if (!shouldAutoStartTour()) return () => {};
  const id = window.setTimeout(() => {
    markTourSeen();
    run();
  }, delayMs);
  return () => window.clearTimeout(id);
}
