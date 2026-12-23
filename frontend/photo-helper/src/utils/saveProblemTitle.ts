import type { useI18n } from '../contexts/I18nContext';
import type { SaveProblem } from '../hooks/useCompetitionSystem';

/** One line saying what is not saved: the whole session, or how many photos. */
export const saveProblemTitle = (problem: SaveProblem, t: ReturnType<typeof useI18n>['t']): string =>
  problem.sessionFailed
    ? t('saveProblem.sessionTitle')
    : t('saveProblem.photosTitle', { count: problem.photos.length });
