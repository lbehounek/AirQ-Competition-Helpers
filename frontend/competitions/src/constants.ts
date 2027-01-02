import { DISCIPLINES, type Discipline } from '@airq/shared-discipline';

export const MAX_AGE_DAYS = 30;
export const MAX_COMPETITIONS = 10;
export const COMPETITIONS_INDEX_FILE = 'competitions-index.json';
/**
 * Ids of competitions that are just being opened from a file (`@airq/shared-project-file`).
 * Kept here because rebuilding the list has to leave the unfinished ones out.
 */
export const OPENING_PROJECTS_FILE = 'opening-projects.json';
export const DEFAULT_DISCIPLINE: Discipline = 'rally';
// Alias for the canonical list rather than a second frozen copy.
export const VALID_DISCIPLINES: readonly Discipline[] = DISCIPLINES;

// For the start page, which knows the disciplines only through this package.
export {
  DEFAULT_UL_CLASS, isNewerDiscipline, OFFERED_DISCIPLINES, UL_CLASS_NAME, UL_CLASSES, withUlClass, type UlClass,
} from '@airq/shared-discipline';
