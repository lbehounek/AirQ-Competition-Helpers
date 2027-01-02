import type {
  CleanupCandidate,
  CompetitionsIndex,
  Discipline,
  UlClass,
} from '@airq/competitions'
import type { CreatedCompetition, RecoveryNotices } from '@airq/shared-platform'
import type { DeletionWait, TabApp } from '@airq/shared-storage'
import type { CompetitionProgress } from './readProgress'

/**
 * All the start page needs from the storage of competitions. The web keeps them in
 * the browser (`landingStorage.ts`). In the Windows app the main process does, and
 * the page only asks it (`desktopStorage.ts`). `platform.ts` chooses.
 */
export interface StartPageStorage {
  /**
   * Remove what is left of a competition whose opening from a file was interrupted, by a
   * closed window for example. Call it before the first `getIndex()`. Never rejects.
   */
  removeInterruptedOpenings(): Promise<void>
  /** The list. Rejects when it cannot be read, and has changed nothing then. */
  getIndex(): Promise<CompetitionsIndex>
  /**
   * The list with the real last change and number of photos of each competition, which
   * the list itself does not know. Every competition then has `photosRead`: false when
   * its photos could not be counted.
   */
  withRealDates(index: CompetitionsIndex): Promise<CompetitionsIndex>
  /** Repairs not shown yet. Ask after `getIndex()`, which is what repairs. Never rejects. */
  takeRecovery(): Promise<RecoveryNotices>
  /** The user has read the notice. */
  dismissRecovery(kind: keyof RecoveryNotices): Promise<void>
  /** Create a competition and make it the open one. `workingDir` is for Windows only, `ulClass` for ultralights. */
  createCompetition(name: string, discipline: Discipline, workingDir?: string, ulClass?: UlClass): Promise<CreatedCompetition>
  rename(id: string, name: string): Promise<void>
  setDiscipline(id: string, discipline: Discipline): Promise<void>
  setUlClass(id: string, ulClass: UlClass): Promise<void>
  setActive(id: string): Promise<void>
  /**
   * Delete a competition with its photos. The entry stays if files remain. `wait` lets
   * the user decide while another tab is still saving it; given up, by the user or
   * because nobody could be asked, it rejects with `DeletionCancelledError`. Never waits
   * for a tab in the Windows app.
   */
  deleteCompetition(id: string, wait?: DeletionWait): Promise<unknown>
  /**
   * The apps that have the competition open in another tab now, to be named before it
   * is deleted. Always empty in the Windows app, which has one window.
   */
  openElsewhere(id: string): Promise<TabApp[]>
  /** What to suggest for deletion; never the open competition. */
  getCleanupCandidates(index: CompetitionsIndex): Promise<CleanupCandidate[]>
  /**
   * Delete one listed competition, checked again right before. Rejects with
   * `CandidateSparedError` when it was opened or changed since it was listed;
   * one that is already gone counts as deleted.
   */
  cleanUpCompetition(candidate: CleanupCandidate): Promise<void>
  /** How far the competition is. Never rejects. */
  getProgress(id: string): Promise<CompetitionProgress>
}
