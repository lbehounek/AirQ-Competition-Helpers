import type { CleanupCandidate, CompetitionsIndex, Discipline } from '@airq/competitions'
import type { ElectronStorageAPI } from '@airq/shared-storage'
import type { CreatedCompetition, RecoveryNotices } from '../services/startPageStorage'

/** Answer of the native folder window; the path is validated by the main process. */
export type PickedDirectory =
  | { canceled: true }
  /** Chosen, but refused: a network or device path, or a folder that vanished. */
  | { canceled: false; error: 'invalid-path' }
  | { canceled: false; path: string }

/**
 * The part of the preload bridge the start page uses. `@airq/shared-storage`
 * declares only the storage part of `window.electronAPI`. The rest is described
 * here, after `frontend/desktop/preload.js`. Nothing is optional, unlike in the two
 * other apps: this page is packed into the same app as the bridge.
 */
export interface StartPageBridge extends ElectronStorageAPI {
  navigateToApp(app: 'map-corridors' | 'photo-helper', competitionId: string): Promise<void>
  getConfig(key: 'locale'): Promise<string | undefined>
  /** False when it could not be stored. */
  setConfig(key: 'locale', value: string): Promise<boolean>
  setMenuLocale(locale: string): Promise<void>
  pickDirectory(startIn: string | null, title: string): Promise<PickedDirectory>
  recovery: {
    get(): Promise<RecoveryNotices>
    dismiss(kind: keyof RecoveryNotices): Promise<void>
  }
  competitions: {
    /** The list with the last change and the number of photos read from disk. */
    library(): Promise<CompetitionsIndex>
    create(name: string, workingDir: string | undefined, discipline: Discipline): Promise<CreatedCompetition>
    setActive(id: string): Promise<unknown>
    setDiscipline(id: string, discipline: Discipline): Promise<unknown>
    rename(id: string, name: string): Promise<unknown>
    delete(id: string): Promise<unknown>
    cleanupCandidates(): Promise<CleanupCandidate[]>
    list(): Promise<CompetitionsIndex>
  }
}
