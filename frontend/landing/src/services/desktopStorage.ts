import { CandidateSparedError, lastChangeMs } from '@airq/competitions'
import type { CleanupCandidate, CompetitionMetadata, CompetitionsIndex, Discipline, UlClass } from '@airq/competitions'
import { cleanUpInterruptedOpenings, windowsBridge, windowsList } from '@airq/shared-project-file'
import { electronStorage, initStorage } from '@airq/shared-storage'
import type { CreatedCompetition, ElectronBridge, RecoveryNotices } from '@airq/shared-platform'
import { readProgress, type CompetitionProgress } from './readProgress'
import type { StartPageStorage } from './startPageStorage'

/**
 * Competitions of the Windows app. The page never writes the list itself: the main
 * process is its only writer, because it also keeps the open competition in the
 * settings (for the menu), the working folders and the notices about repairs.
 */
export class DesktopStorage implements StartPageStorage {
  private readonly api: ElectronBridge

  constructor(api: ElectronBridge) {
    this.api = api
  }

  /** The main process changes the list for it, see `windowsList`. */
  async removeInterruptedOpenings(): Promise<void> {
    const bridge = windowsBridge()
    if (bridge) await cleanUpInterruptedOpenings(electronStorage, { list: windowsList(bridge) })
  }

  /**
   * The list, read from disk by every call. It has an open competition whenever there
   * is any. None is open when the sample is the only one, for example; the one changed
   * last is opened then, so that the page and the menu shortcuts have something to
   * work with.
   */
  async getIndex(): Promise<CompetitionsIndex> {
    const index = await this.api.competitions.list()
    const { competitions, activeCompetitionId } = index
    if (competitions.length === 0 || competitions.some((c) => c.id === activeCompetitionId)) return index
    const dated = (await this.withRealDates(index)).competitions
    const [latest] = [...dated].sort((a, b) => (lastChangeMs(b) ?? 0) - (lastChangeMs(a) ?? 0))
    // The list itself is fine, so a failure here must not hide it from the user.
    await this.api.competitions.setActive(latest.id).catch((e: unknown) => console.error('Failed to open a competition:', e))
    return { ...index, activeCompetitionId: latest.id }
  }

  /**
   * The same list with the real last change and number of photos of each competition,
   * which the map never writes into it. Apart from `getIndex`, because the main
   * process reads every route for it: with many big ones the page would stay empty
   * for that long. Never rejects: the list is usable without it, and `photosRead`
   * then says of each competition that its photos were not counted.
   */
  async withRealDates(index: CompetitionsIndex): Promise<CompetitionsIndex> {
    let facts = new Map<string, CompetitionMetadata>()
    try {
      facts = new Map((await this.api.competitions.library()).competitions.map((c) => [c.id, c]))
    } catch (e) {
      console.error('Failed to read the last changes:', e)
    }
    return {
      ...index,
      competitions: index.competitions.map((c) => {
        const { lastModified, photoCount, photosRead = false } = facts.get(c.id) ?? c
        return { ...c, lastModified, photoCount, photosRead }
      }),
    }
  }

  /** The main process keeps a notice until it is dismissed, so a reload shows it again. */
  async takeRecovery(): Promise<RecoveryNotices> {
    try {
      return await this.api.recovery.get()
    } catch (e) {
      console.error('Failed to read recovery notices:', e)
      return {}
    }
  }

  async dismissRecovery(kind: keyof RecoveryNotices): Promise<void> {
    await this.api.recovery.dismiss(kind)
  }

  async createCompetition(name: string, discipline: Discipline, workingDir?: string, ulClass?: UlClass): Promise<CreatedCompetition> {
    return this.api.competitions.create(name, workingDir, discipline, ulClass)
  }

  async rename(id: string, name: string): Promise<void> {
    await this.api.competitions.rename(id, name)
  }

  async setDiscipline(id: string, discipline: Discipline): Promise<void> {
    await this.api.competitions.setDiscipline(id, discipline)
  }

  async setUlClass(id: string, ulClass: UlClass): Promise<void> {
    await this.api.competitions.setUlClass(id, ulClass)
  }

  async setActive(id: string): Promise<void> {
    await this.api.competitions.setActive(id)
  }

  /** Nothing is ever open elsewhere: the app runs once and has one window. */
  async openElsewhere(): Promise<[]> {
    return []
  }

  /** One that is already gone, by a repeated click for example, counts as deleted. */
  async deleteCompetition(id: string): Promise<void> {
    try {
      await this.api.competitions.delete(id)
    } catch (e) {
      // Asked only now, from a fresh list: IPC does not carry the kind of an error.
      if (await this.exists(id)) throw e
    }
  }

  /** Is the competition still in the list, as it is on disk right now? */
  private async exists(id: string): Promise<boolean> {
    return (await this.api.competitions.list()).competitions.some((c) => c.id === id)
  }

  /** Never rejects: only a suggestion is lost, the competitions themselves are listed. */
  async getCleanupCandidates(index: CompetitionsIndex): Promise<CleanupCandidate[]> {
    try {
      // The main process leaves out what is open by ITS list, which may be newer or
      // older than the one this page shows.
      return (await this.api.competitions.cleanupCandidates())
        .filter((c) => c.competition.id !== index.activeCompetitionId)
    } catch (e) {
      console.error('Failed to look for old competitions:', e)
      return []
    }
  }

  /**
   * Asked again right before each deletion: the user confirmed what the dialog
   * showed, and that may be old. The app runs only once since 2026-12-29, but the
   * files can change without it (a restored backup, another program). The condition is that of `isStillCandidate` in
   * `@airq/competitions`; the main process has already read the disk for it.
   */
  async cleanUpCompetition(candidate: CleanupCandidate): Promise<void> {
    const { id } = candidate.competition
    const current = (await this.api.competitions.cleanupCandidates()).find((c) => c.competition.id === id)
    if (!current) {
      // No longer offered: either it is in use again, or it does not exist.
      if (!(await this.exists(id))) return
      throw new CandidateSparedError(id)
    }
    if (current.changedAt > candidate.changedAt) throw new CandidateSparedError(id)
    await this.deleteCompetition(id)
  }

  /** Only reads, through the same storage calls both apps use on Windows. */
  async getProgress(id: string): Promise<CompetitionProgress> {
    try {
      const storage = await initStorage()
      const { root } = await storage.init()
      return await readProgress(storage, await storage.getDirectoryHandle(root, 'competitions', { create: true }), id)
    } catch (e) {
      console.error('Failed to read the progress:', e)
      return { map: null, editor: null, thumbs: [], isEmpty: false }
    }
  }
}
