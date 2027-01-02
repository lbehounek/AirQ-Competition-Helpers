/**
 * Every outcome of saving and opening in words. No React here: a test goes through all
 * statuses of the API, and the compiler refuses one without a text.
 */
import { withUlClass } from '@airq/shared-discipline';
import type { TabApp } from '@airq/shared-storage';
import { shellText, type ShellLocale } from '@airq/shared-shell/texts';
import type { CheckedProject, CheckProjectResult } from '../checkProject';
import type { OpenProjectResult } from '../openProject';
import type { WriteResult } from '../outside';
import type { PhotoProblem } from '../photos';
import type { SaveProjectResult } from '../saveProject';
import type { LostVariants } from '../variants';
import { projectTexts, sizeText, type ProjectTextKey } from './texts';

/** A message with what happened, what to do, and the photos or variants it is about. */
export interface Notice {
  severity: 'info' | 'warning' | 'error';
  /** Missing for a warning that is one of several in a list. */
  title?: string;
  lines: string[];
  photos?: string[];
}

export type SavedProject = Extract<SaveProjectResult, { status: 'saved' }>;
/** `unsaved`: the page could not store its last changes, so nothing was even read. */
export type SaveFailure = Exclude<SaveProjectResult, SavedProject | { status: 'cancelled' }> | { status: 'unsaved' };
export type WriteFailure = Extract<WriteResult, { status: 'not-enough-space' | 'failed' }>;
export type CheckFailure = Exclude<CheckProjectResult, { status: 'ok' | 'cancelled' }>;
/** `photos-missing` is a question and not a failure, and is asked before opening. */
export type OpenFailure = Exclude<OpenProjectResult, { status: 'opened' | 'photos-missing' }>;

const lines = (...all: Array<string | false | null | undefined>) => all.filter((line): line is string => Boolean(line));

/** Names of apps for the middle of a sentence. */
export const appNames = (locale: ShellLocale, apps: readonly TabApp[]): string => apps.map((app) => shellText(locale, app)).join(', ');

/**
 * "UL · B, C · " before the facts of a competition of ultralights: two of one day differ only
 * in the class, and this is where one of them is picked to be saved or opened. Empty for the
 * other disciplines, whose dialogs stay as they were.
 */
export const classPrefix = (locale: ShellLocale, { discipline, ulClass }: { discipline?: unknown; ulClass?: unknown }): string =>
  (discipline === 'ul' ? `${withUlClass(shellText(locale, 'ul'), discipline, ulClass)} · ` : '');

/** `IMG_1.jpg – the photo file is missing`, one line per photo. */
export function photoLines(locale: ShellLocale, problems: readonly PhotoProblem[]): string[] {
  const t = projectTexts(locale);
  return problems.map(({ filename, reason }) => t('photo.item', { name: filename || t('photo.unnamed'), reason: t(`photo.${reason}`) }));
}

/** Variants of the course that are missing: all of them (`all`), or some with their names (`some`). */
function variantNotices(
  locale: ShellLocale,
  lost: LostVariants,
  keys: { all: ProjectTextKey; some: ProjectTextKey },
): Notice[] {
  const t = projectTexts(locale);
  if (lost.all) return [{ severity: 'warning', lines: [t(keys.all)] }];
  return lost.names.length > 0
    ? [{ severity: 'warning', lines: [t(keys.some)], photos: lost.names.map((name) => name || t('variant.unnamed')) }]
    : [];
}

/** Needed and free space, as far as it is known. */
function spaceLine(locale: ShellLocale, neededBytes: number, freeBytes: number | null): string {
  const needed = sizeText(locale, neededBytes);
  return freeBytes === null
    ? projectTexts(locale)('space.needed', { needed })
    : projectTexts(locale)('space.both', { needed, free: sizeText(locale, freeBytes) });
}

/** Why there is no file. */
export function describeSaveFailure(locale: ShellLocale, failure: SaveFailure): Notice {
  const t = projectTexts(locale);
  const key = failure.status === 'unreadable' ? (`unreadable-${failure.reason}` as const) : failure.status;
  const part = failure.status === 'unreadable' ? t(`saveFailed.part.${failure.part}`) : '';
  return { severity: 'error', title: t(`saveFailed.${key}.title`), lines: [t(`saveFailed.${key}.body`, { part })] };
}

/**
 * What the finished file does not contain. Shown BEFORE it is written: the user may have
 * the missing photo at hand now, and not a year later when they need the file.
 */
export function saveWarnings(locale: ShellLocale, saved: SavedProject, openIn: readonly TabApp[] = []): Notice[] {
  const t = projectTexts(locale);
  const warning = (line: string, photos?: string[]): Notice => ({ severity: 'warning', lines: [line], ...(photos ? { photos } : {}) });
  return [
    ...(openIn.length > 0 ? [warning(t('saveWarning.elsewhere', { apps: appNames(locale, openIn) }))] : []),
    ...(saved.photoProblems.length > 0 ? [warning(t('saveWarning.photos'), photoLines(locale, saved.photoProblems))] : []),
    ...(saved.editsLost.length > 0 ? [warning(t('saveWarning.edits'), saved.editsLost.map(({ filename }) => filename || t('photo.unnamed')))] : []),
    ...(saved.valuesLost.length > 0 ? [warning(t('saveWarning.values', { parts: saved.valuesLost.map((part) => t(`part.${part}`)).join(', ') }))] : []),
    ...(saved.layoutUnknown ? [warning(t('saveWarning.layout'))] : []),
    ...(saved.originalRouteLost ? [warning(t('saveWarning.route'))] : []),
    ...variantNotices(locale, saved.lostVariants, { all: 'saveWarning.variantsAll', some: 'saveWarning.variants' }),
  ];
}

/** Why the finished file is not on the disk. */
export function describeWriteFailure(locale: ShellLocale, failure: WriteFailure): Notice {
  const t = projectTexts(locale);
  if (failure.status === 'not-enough-space') {
    return {
      severity: 'error',
      title: t('saveFailed.not-enough-space.title'),
      lines: [spaceLine(locale, failure.neededBytes, failure.freeBytes), t('saveFailed.not-enough-space.body')],
    };
  }
  return { severity: 'error', title: t('saveFailed.write-failed.title'), lines: [t('saveFailed.write-failed.body')] };
}

export interface OpeningContext {
  isWindows: boolean;
}

/** Why the chosen file cannot be opened. Nothing has been written at this point. */
export function describeCheckFailure(locale: ShellLocale, failure: CheckFailure, { isWindows }: OpeningContext): Notice {
  const t = projectTexts(locale);
  const { status } = failure;
  const body = status === 'newer-format' && isWindows ? t('openFailed.newer-format.bodyWindows') : t(`openFailed.${status}.body`);
  return { severity: 'error', title: t(`openFailed.${status}.title`), lines: [body] };
}

/** Why the competition is not open, and whether anything is left of the attempt. */
export function describeOpenFailure(locale: ShellLocale, failure: OpenFailure, { isWindows }: OpeningContext): Notice {
  const t = projectTexts(locale);
  const { status } = failure;
  const key = (field: 'title' | 'body') => `openFailed.${status}.${field}` as ProjectTextKey;
  const isSpace = status === 'not-enough-space';
  const body = 'busy' in failure && failure.busy && !isWindows ? t('openFailed.busy')
    : status === 'list-unavailable' && isWindows ? t('openFailed.list-unavailable.bodyWindows')
    : status === 'unreadable' ? t('openFailed.unreadable.bodyOpening')
    : t(key('body'));
  return {
    severity: status === 'cancelled' ? 'info' : 'error',
    title: t(key('title')),
    lines: lines(
      isSpace && spaceLine(locale, failure.neededBytes, failure.freeBytes),
      body,
      t('openFailed.nothingChanged'),
      'cleanedUp' in failure && !failure.cleanedUp && t('openFailed.leftovers'),
    ),
  };
}

/** What the user should know before a checked file is opened. Empty: no need to ask. */
export function openWarnings(locale: ShellLocale, project: CheckedProject): Notice[] {
  const t = projectTexts(locale);
  return [
    ...(project.photoProblems.length > 0
      ? [{ severity: 'warning' as const, lines: [t('open.missing'), t('open.missingHint')], photos: photoLines(locale, project.photoProblems) }]
      : []),
    ...variantNotices(locale, project.lostVariants, { all: 'open.variantsAll', some: 'open.variants' }),
    ...(project.discipline ? [] : [{ severity: 'warning' as const, lines: [t('open.noDiscipline')] }]),
  ];
}
