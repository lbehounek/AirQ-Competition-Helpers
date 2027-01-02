import {
  addCompetition,
  createMetadata,
  CandidateSparedError,
  findCleanupCandidates,
  forgetOpenedHere,
  isStillCandidate,
  loadCompetitionsIndex,
  loadCompetitionsIndexToShow,
  rememberOpenedHere,
  removeCompetition,
  renameCompetition,
  saveCompetitionsIndex,
  setActive,
  setDiscipline,
  setUlClass,
  withFactsFromDisk,
  withOpenedHere,
} from '@airq/competitions'
import type {
  CleanupCandidate,
  CompetitionMetadata,
  CompetitionsIndex,
  Discipline,
  UlClass,
  IndexLocation,
  IndexRecovery,
  LoadedIndex,
  StorageStats,
} from '@airq/competitions'
import { cleanUpInterruptedOpenings } from '@airq/shared-project-file'
import {
  appsWithOpenCompetition,
  closeCompetitionTabs,
  DeletionCancelledError,
  initStorage,
  isLockBusy,
  opfsStorage,
  withIndexLock,
  withSessionLock,
  type DeletionWait,
  type DirectoryHandle,
  type SafeReadStorage,
  type StorageHandles,
  type TabApp,
} from '@airq/shared-storage'
import type { RecoveryNotices } from '@airq/shared-platform'

import { StorageOpenError } from './loadFailure'
import { readProgress, type CompetitionProgress } from './readProgress'
import type { StartPageStorage } from './startPageStorage'

type EmptySession = {
  id: string
  version: 1
  createdAt: string
  updatedAt: string
  mode: 'track'
  competition_name: string
  sets: Record<'set1' | 'set2', { title: string; photos: never[] }>
  setsTrack: Record<'set1' | 'set2', { title: string; photos: never[] }>
  setsTurning: Record<'set1' | 'set2', { title: string; photos: never[] }>
}

function makeEmptySession(name: string, now: string): EmptySession {
  const randomId = `session-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
  return {
    id: randomId,
    version: 1,
    createdAt: now,
    updatedAt: now,
    mode: 'track',
    competition_name: name,
    sets: {
      set1: { title: 'SP - TPX', photos: [] },
      set2: { title: 'TPX - FP', photos: [] },
    },
    setsTrack: {
      set1: { title: 'SP - TPX', photos: [] },
      set2: { title: 'TPX - FP', photos: [] },
    },
    setsTurning: {
      set1: { title: '', photos: [] },
      set2: { title: '', photos: [] },
    },
  }
}

/**
 * How long opening an older competition waits for the lock of the list. Shorter than other
 * changes, because it goes on without it; see `setActive`.
 */
const ACTIVE_WAIT_MS = 2000

/**
 * Competitions kept in the browser (OPFS): the web version.
 *
 * LOCKS (2026-12-29). Everything that changes the list, or decides by it what to delete,
 * runs inside `withIndexLock`, because the editor and other tabs change it too. Only
 * showing an intact list does without it (`getIndex`, 2026-12-31). A method that
 * also needs a competition for itself takes that lock FIRST: `closeCompetitionTabs`,
 * then `withSessionLock`, then `withIndexLock`, never in another order.
 */
export class LandingStorage implements StartPageStorage {
  private storage: SafeReadStorage | null = null
  private handles: StorageHandles | null = null
  private competitionsDir: DirectoryHandle | null = null
  /** The last repair the user has not been told about yet; see `takeRecovery`. */
  private recovery: IndexRecovery | null = null

  /** Open the storage, once. Rejects with a `StorageOpenError` when the browser does not let us. */
  async initialize(): Promise<void> {
    if (this.storage && this.handles && this.competitionsDir) return
    try {
      this.storage = await initStorage()
      this.handles = await this.storage.init()
      this.competitionsDir = await this.storage.getDirectoryHandle(
        this.handles.root,
        'competitions',
        { create: true },
      )
    } catch (e) {
      throw new StorageOpenError(e)
    }
  }

  /** Without a note about an opening it reads one small file; see the package. */
  async removeInterruptedOpenings(): Promise<void> {
    await cleanUpInterruptedOpenings(opfsStorage)
  }

  /** Handles the shared index code works on. Call after `initialize()`. */
  private get location(): IndexLocation<DirectoryHandle> {
    return { root: this.handles!.root, competitionsDir: this.competitionsDir! }
  }

  /**
   * Read the competitions index for showing it. An intact one is read also while another
   * tab holds its lock. A damaged or missing one is repaired from the competition
   * directories, under the lock. Never replaces an index it could not read:
   * that rejects with `CompetitionsIndexUnavailableError` (STO-N02, SEC-N01).
   */
  async getIndex(): Promise<CompetitionsIndex> {
    return withOpenedHere(await this.getStoredIndex())
  }

  /** `getIndex` as it is in the file, without what is open in this tab only. */
  private async getStoredIndex(): Promise<CompetitionsIndex> {
    await this.initialize()
    return this.noteRecovery(await loadCompetitionsIndexToShow(this.storage!, this.location, withIndexLock))
  }

  /**
   * The index as a deletion has to see it: as no other tab is changing it. Rejects when
   * another tab keeps the lock, and that before any file is gone: with the lock taken only
   * at the end, the competition would stay in the list without its files.
   */
  private async getIndexForDeletion(): Promise<CompetitionsIndex> {
    await this.initialize()
    return withOpenedHere(await withIndexLock(() => this.loadIndex()))
  }

  /** Read the index, and repair it when needed; the caller holds the index lock. */
  private async loadIndex(): Promise<CompetitionsIndex> {
    return this.noteRecovery(await loadCompetitionsIndex(this.storage!, this.location))
  }

  /** The index out of what loading gave, with a repair kept for `takeRecovery`. */
  private noteRecovery(loaded: LoadedIndex): CompetitionsIndex {
    // Remembered rather than returned: any caller may trigger the repair
    // (create, delete, switch), but only the page can tell the user.
    if (loaded.recovery) this.recovery = loaded.recovery
    return loaded.index
  }

  /**
   * Change the list: read it, apply `change`, write it, with nobody in between.
   * Returns the new list. Read and written under one lock; with a lock around each
   * of the two, a change made by another tab in between would be lost (STO-10). `waitMs`:
   * how long to wait for the lock; see `withIndexLock`.
   *
   * What was opened while another tab held the list is written first. Otherwise deleting
   * the competition the list still named as the open one would choose a third one, instead
   * of the one the user has open (2026-12-31).
   */
  private async changeIndex(change: (index: CompetitionsIndex) => CompetitionsIndex, waitMs?: number): Promise<CompetitionsIndex> {
    await this.initialize()
    return withIndexLock(async () => {
      const stored = await this.loadIndex()
      const next = change(withOpenedHere(stored))
      if (next !== stored) await saveCompetitionsIndex(this.storage!, this.location, next)
      forgetOpenedHere() // the list knows by now
      return next
    }, waitMs)
  }

  /** The repair to report to the user, once; empty when there was none. */
  async takeRecovery(): Promise<RecoveryNotices> {
    const recovery = this.recovery
    this.recovery = null
    return recovery ? { index: recovery } : {}
  }

  /** Nothing to do: a notice taken above is not offered again. */
  async dismissRecovery(): Promise<void> {}

  /**
   * Create an empty competition and make it the open one.
   *
   * All of it under the index lock. The list is read before anything is created: if
   * it cannot be read, the new directory would be one that no list mentions. And it
   * is read only once: an empty list is checked against the directories, and that
   * check would report the directory created in between as a recovered competition.
   */
  async createCompetition(name: string, discipline?: Discipline, _workingDir?: string, ulClass?: UlClass): Promise<CompetitionMetadata> {
    await this.initialize()
    return withIndexLock(async () => {
      const current = await this.loadIndex()
      const metadata = createMetadata({ name, discipline, ulClass })
      const compDir = await this.storage!.getDirectoryHandle(
        this.competitionsDir!,
        metadata.id,
        { create: true },
      )
      await this.storage!.getDirectoryHandle(compDir, 'photos', { create: true })
      await this.storage!.writeJSON(compDir, 'session.json', makeEmptySession(name, metadata.createdAt))

      const next = addCompetition(current, metadata)
      await saveCompetitionsIndex(this.storage!, this.location, next)
      forgetOpenedHere() // the new one is the later choice
      return next.competitions.find((c) => c.id === metadata.id)!
    })
  }

  /**
   * Empty the competition's folder; rejects if anything is left in it.
   *
   * The check matters because OPFS `clearDirectory` swallows every failure
   * (a file open in another tab, for one). Dropping the index entry anyway
   * would report a clean delete while the photos kept taking up space with
   * nothing pointing at them. The empty folder itself stays: the storage
   * interface has no way to remove it.
   */
  private async clearCompetitionDir(id: string): Promise<void> {
    let compDir: DirectoryHandle
    try {
      compDir = await this.storage!.getDirectoryHandle(this.competitionsDir!, id, { create: false })
    } catch (e) {
      // Already gone is what we want; the caller still removes the entry.
      if ((e as { name?: string } | null)?.name === 'NotFoundError') return
      throw e
    }
    await this.storage!.clearDirectory(compDir)
    const left = await this.storage!.listDirectory(compDir)
    if (left.length > 0) {
      throw new Error(`Competition ${id} was not fully deleted: ${left.length} item(s) left`)
    }
  }

  /**
   * The list with the last change of each competition as it really was. Photo
   * Placement saves without touching the list, so by the list alone a
   * competition worked on for weeks looks untouched since it was created, right
   * next to its Delete button (review of 2026-12-28).
   */
  async withRealDates(index: CompetitionsIndex): Promise<CompetitionsIndex> {
    await this.initialize()
    const competitions = await Promise.all(
      index.competitions.map((c) => withFactsFromDisk(c, this.storage!, this.competitionsDir!)),
    )
    return { ...index, competitions }
  }

  /**
   * Competitions to suggest for deletion: untouched the longest, never the
   * active one, with last change and photo count read from disk.
   */
  async getCleanupCandidates(index: CompetitionsIndex): Promise<CleanupCandidate[]> {
    await this.initialize()
    return findCleanupCandidates(index, this.storage!, this.competitionsDir!)
  }

  /**
   * Delete one listed competition as part of a clean-up. Checked again against
   * the current index, because another tab may have opened or edited this very
   * competition while the confirmation dialog was on screen; rejects with
   * `CandidateSparedError` then.
   */
  async cleanUpCompetition(candidate: CleanupCandidate): Promise<void> {
    const { id } = candidate.competition
    const index = await this.getIndexForDeletion()
    // Deleted by another tab meanwhile: the user has what they asked for.
    if (!index.competitions.some((c) => c.id === id)) return
    // Somebody has it open right now, perhaps without having changed it yet.
    if ((await this.openElsewhere(id)).length > 0) throw new CandidateSparedError(id)
    if (!(await isStillCandidate(candidate, index, this.storage!, this.competitionsDir!))) {
      throw new CandidateSparedError(id)
    }
    try {
      await this.deleteCompetition(id)
    } catch (e) {
      // Opened since the look above, and still saving: in use after all.
      if (e instanceof DeletionCancelledError) throw new CandidateSparedError(id)
      throw e
    }
  }

  /** The apps that have the competition open in another tab now. */
  async openElsewhere(id: string): Promise<TabApp[]> {
    return appsWithOpenCompetition(id)
  }

  /**
   * Delete a competition with its photos. The entry stays if files remain.
   *
   * When it was the open one, the one worked on last takes its place. The shared
   * rule takes the first in the list, which is normally the oldest.
   *
   * A tab that has it open is closed first, or it would go on working on something
   * that is gone and could put files back into the folder (STO-11, 2026-12-29). While
   * that tab is still saving, only `wait` may end the waiting; see `closeCompetitionTabs`.
   */
  async deleteCompetition(id: string, wait?: DeletionWait): Promise<{ activeCompetitionId: string | null }> {
    await this.initialize()
    const reopenTabs = await closeCompetitionTabs(id, undefined, wait)
    try {
      // Held until the list is written: a save of an editor in a browser that has no
      // tab locks would otherwise find the competition still listed.
      return await withSessionLock(id, () => this.deleteClosedCompetition(id))
    } finally {
      // A tab that was waiting for the competition now opens, and says it is gone.
      reopenTabs()
    }
  }

  /** The deletion itself; the caller holds every lock of the competition. */
  private async deleteClosedCompetition(id: string): Promise<{ activeCompetitionId: string | null }> {
    const before = await this.getIndexForDeletion()
    // Deleted by another tab meanwhile: the user has what they asked for.
    if (!before.competitions.some((c) => c.id === id)) return { activeCompetitionId: before.activeCompetitionId }

    // Read before the index lock is taken: it looks into every folder.
    const changed = new Map(
      before.activeCompetitionId === id
        ? (await this.withRealDates(before)).competitions.map((c) => [c.id, Date.parse(c.lastModified) || 0])
        : [],
    )
    await this.clearCompetitionDir(id)
    const { activeCompetitionId } = await this.changeIndex((current) => {
      if (!current.competitions.some((c) => c.id === id)) return current
      const { index: next } = removeCompetition(current, id)
      if (current.activeCompetitionId !== id || next.competitions.length < 2) return next
      const changedAt = (c: CompetitionMetadata) => changed.get(c.id) ?? (Date.parse(c.lastModified) || 0)
      return setActive(next, next.competitions.reduce((a, b) => (changedAt(b) > changedAt(a) ? b : a)).id)
    })
    return { activeCompetitionId }
  }

  /**
   * Open another competition. While another tab holds the list it is open in this tab only:
   * the tools get its id in the address, so the user can work, and a hung tab must not lock
   * them out of it (2026-12-31). The next change that gets the lock puts it into the list.
   */
  async setActive(id: string): Promise<void> {
    try {
      await this.changeIndex((index) => setActive(index, id), ACTIVE_WAIT_MS)
    } catch (e) {
      if (!isLockBusy(e)) throw e
      const stored = await this.getStoredIndex()
      setActive(stored, id) // throws for one that is not in the list any more
      rememberOpenedHere(stored, id)
    }
  }

  async setDiscipline(id: string, discipline: Discipline): Promise<void> {
    await this.changeIndex((index) => setDiscipline(index, id, discipline))
  }

  async setUlClass(id: string, ulClass: UlClass): Promise<void> {
    await this.changeIndex((index) => setUlClass(index, id, ulClass))
  }

  /**
   * Rename a competition in the list, which is where every part of the app reads
   * the name, and in the editor's session, which is used to rebuild a lost list.
   */
  async rename(id: string, name: string): Promise<void> {
    const next = await this.changeIndex((index) => renameCompetition(index, id, name))
    // Best effort, as in the Windows app: a session that is missing or damaged
    // must not fail the rename, and a damaged one is left as it is.
    try {
      const dir = await this.storage!.getDirectoryHandle(this.competitionsDir!, id, { create: false })
      // The editor may be saving the same file in another tab. The index lock is
      // free again by now, as the order of locks demands.
      await withSessionLock(id, async () => {
        const session = await this.storage!.readJSONResult<Record<string, unknown>>(dir, 'session.json')
        if (session.status !== 'ok' || !session.data || typeof session.data !== 'object') return
        await this.storage!.writeJSON(dir, 'session.json', {
          ...session.data,
          competition_name: next.competitions.find((c) => c.id === id)!.name,
          updatedAt: new Date().toISOString(),
        })
      })
    } catch (e) {
      console.error('The name was not copied into the session:', e)
    }
  }

  /** How far the competition is; see `readProgress`. */
  async getProgress(id: string): Promise<CompetitionProgress> {
    await this.initialize()
    return readProgress(this.storage!, this.competitionsDir!, id)
  }

  async getStorageStats(): Promise<StorageStats> {
    await this.initialize()
    try {
      const estimate = await this.storage!.getStorageEstimate()
      const usedBytes = estimate?.usage ?? null
      const quotaBytes = estimate?.quota ?? null
      let percentUsed: number | null = null
      let isLow = false
      let isCritical = false
      if (usedBytes !== null && quotaBytes !== null && quotaBytes > 0) {
        percentUsed = Math.round((usedBytes / quotaBytes) * 100)
        isLow = percentUsed >= 80
        isCritical = percentUsed >= 95
      }
      return { usedBytes, quotaBytes, percentUsed, isLow, isCritical }
    } catch {
      return {
        usedBytes: null,
        quotaBytes: null,
        percentUsed: null,
        isLow: false,
        isCritical: false,
      }
    }
  }
}

export const landingStorage = new LandingStorage()
