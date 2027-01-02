// Re-exported, never redeclared. `@airq/shared-discipline` is the single
// source of truth for this type and its allowlist — that package exists
// precisely to stop a second copy drifting out of sync.
export type { Discipline, UlClass } from '@airq/shared-discipline';
import type { Discipline, UlClass } from '@airq/shared-discipline';

export interface CompetitionMetadata {
  id: string;
  name: string;
  discipline?: Discipline;
  /**
   * Class of a competition of ultralights; missing = `DEFAULT_UL_CLASS`. Here and not only in
   * the map, so that the list can tell two competitions of one day apart. It stays when the
   * discipline changes, as the rest of the work does, and nothing else reads it then. An
   * older version keeps the field without knowing it.
   */
  ulClass?: UlClass;
  createdAt: string;
  lastModified: string;
  photoCount: number;
  /**
   * Whether `photoCount` was counted in the folder. False: the folder could not be
   * read, so the number is only what the list says, often 0. Missing: nobody has
   * looked yet. For showing only, set by `withFactsFromDisk` and never stored.
   */
  photosRead?: boolean;
  isActive: boolean;
  /** Desktop only: the folder every export dialog of this competition opens in. */
  workingDir?: string;
}

export interface CompetitionsIndex {
  competitions: CompetitionMetadata[];
  activeCompetitionId: string | null;
  version: number;
}

export interface Competition<TSession = unknown> {
  id: string;
  name: string;
  discipline?: Discipline;
  createdAt: string;
  lastModified: string;
  photoCount: number;
  session: TSession;
}

export type CleanupReason = 'age' | 'excess';

export interface CleanupCandidate {
  competition: CompetitionMetadata;
  /**
   * When it was last changed, in epoch ms, as the rule understood it. Show THIS
   * date: `competition.lastModified` may be missing or unreadable.
   */
  changedAt: number;
  reason: CleanupReason;
  daysOld?: number;
  estimatedSizeMB?: number;
}

/** What a confirmed bulk delete did NOT delete; both lists empty = all gone. */
export interface CleanupOutcome {
  /** The delete itself went wrong; trying again makes sense. */
  failed: CleanupCandidate[];
  /** Left alone on purpose (opened or changed meanwhile); a retry cannot help. */
  spared: CleanupCandidate[];
}

export interface CleanupSuggestion {
  candidates: CleanupCandidate[];
  totalStorageToFree: string;
  currentCompetitionCount: number;
  wouldKeepCompetitions: number;
}

export interface StorageStats {
  usedBytes: number | null;
  quotaBytes: number | null;
  percentUsed: number | null;
  isLow: boolean;
  isCritical: boolean;
}

export type CleanupAction = 'confirm' | 'decline' | 'postpone';
