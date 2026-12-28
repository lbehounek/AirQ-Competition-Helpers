import {
  addCompetition,
  createMetadata,
  CandidateSparedError,
  findCleanupCandidates,
  isStillCandidate,
  loadCompetitionsIndex,
  removeCompetition,
  renameCompetition,
  saveCompetitionsIndex,
  setActive,
  setDiscipline,
  withFactsFromDisk,
} from '@airq/competitions'
import type {
  CleanupCandidate,
  CompetitionMetadata,
  CompetitionsIndex,
  Discipline,
  IndexLocation,
  IndexRecovery,
  StorageStats,
} from '@airq/competitions'
import {
  createSerialQueue,
  initStorage,
  withSessionLock,
  type DirectoryHandle,
  type SafeReadStorage,
  type SerialQueue,
  type StorageHandles,
} from '@airq/shared-storage'

import { editorProgress, mapProgress, type EditorProgress, type MapProgress } from './progress'

/** What the start page shows about the open competition. Null: could not be read. */
export interface CompetitionProgress {
  map: MapProgress | null
  editor: EditorProgress | null
  /** Small pictures of the first photos on the sheets, as many as could be read. */
  thumbs: Blob[]
}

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

export class LandingStorage {
  private storage: SafeReadStorage | null = null
  private handles: StorageHandles | null = null
  private competitionsDir: DirectoryHandle | null = null
  /**
   * Orders index loads. A load can now write (backup, repair), and React's
   * StrictMode starts two at once: unordered, both would repair the same file.
   */
  private readonly loadQueue: SerialQueue = createSerialQueue()
  /** The last repair the user has not been told about yet; see `takeRecovery`. */
  private recovery: IndexRecovery | null = null

  async initialize(): Promise<void> {
    if (this.storage && this.handles && this.competitionsDir) return
    this.storage = await initStorage()
    this.handles = await this.storage.init()
    this.competitionsDir = await this.storage.getDirectoryHandle(
      this.handles.root,
      'competitions',
      { create: true },
    )
  }

  /** Handles the shared index code works on. Call after `initialize()`. */
  private get location(): IndexLocation<DirectoryHandle> {
    return { root: this.handles!.root, competitionsDir: this.competitionsDir! }
  }

  /**
   * Read the competitions index, repairing it from the competition directories
   * when it is damaged or missing. Never replaces an index it could not read:
   * that rejects with `CompetitionsIndexUnavailableError` (STO-N02, SEC-N01).
   */
  async getIndex(): Promise<CompetitionsIndex> {
    await this.initialize()
    return this.loadQueue(async () => {
      const loaded = await loadCompetitionsIndex(this.storage!, this.location)
      // Remembered rather than returned: any caller may trigger the repair
      // (create, delete, switch), but only the page can tell the user.
      if (loaded.recovery) this.recovery = loaded.recovery
      return loaded.index
    })
  }

  /** The repair to report to the user, once; null when there was none. */
  takeRecovery(): IndexRecovery | null {
    const recovery = this.recovery
    this.recovery = null
    return recovery
  }

  async writeIndex(index: CompetitionsIndex): Promise<void> {
    await this.initialize()
    await saveCompetitionsIndex(this.storage!, this.location, index)
  }

  async createCompetition(name: string, discipline?: Discipline): Promise<CompetitionMetadata> {
    await this.initialize()

    // Before anything is created: if the list cannot be read, the new directory
    // would be one that no list mentions. The index is read only here, not again
    // below: an empty index is checked against the directories, and that check
    // would report the directory created in between as a recovered competition.
    const current = await this.getIndex()

    const metadata = createMetadata({ name, discipline })
    const compDir = await this.storage!.getDirectoryHandle(
      this.competitionsDir!,
      metadata.id,
      { create: true },
    )
    await this.storage!.getDirectoryHandle(compDir, 'photos', { create: true })

    const emptySession = makeEmptySession(name, metadata.createdAt)
    await this.storage!.writeJSON(compDir, 'session.json', emptySession)

    const next = addCompetition(current, metadata)
    await this.writeIndex(next)

    return next.competitions.find((c) => c.id === metadata.id)!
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
    const index = await this.getIndex()
    // Deleted by another tab meanwhile: the user has what they asked for.
    if (!index.competitions.some((c) => c.id === id)) return
    if (!(await isStillCandidate(candidate, index, this.storage!, this.competitionsDir!))) {
      throw new CandidateSparedError(id)
    }
    await this.deleteCompetition(id)
  }

  /**
   * Delete a competition with its photos. The entry stays if files remain.
   *
   * When it was the open one, the one worked on last takes its place. The shared
   * rule takes the first in the list, which is normally the oldest.
   */
  async deleteCompetition(id: string): Promise<{ activeCompetitionId: string | null }> {
    await this.initialize()

    // Held until the list is written: an editor finishing a save in between would
    // still find the competition listed and put its session back into the folder.
    return withSessionLock(id, async () => {
      const current = await this.getIndex()
      // Deleted by another tab meanwhile: the user has what they asked for.
      if (!current.competitions.some((c) => c.id === id)) return { activeCompetitionId: current.activeCompetitionId }

      let { index: next } = removeCompetition(current, id)
      if (current.activeCompetitionId === id && next.competitions.length > 1) {
        const changed = (c: CompetitionMetadata) => Date.parse(c.lastModified) || 0
        const { competitions } = await this.withRealDates(next)
        next = setActive(next, competitions.reduce((a, b) => (changed(b) > changed(a) ? b : a)).id)
      }
      await this.clearCompetitionDir(id)
      await this.writeIndex(next)
      return { activeCompetitionId: next.activeCompetitionId }
    })
  }

  async setActive(id: string): Promise<void> {
    const current = await this.getIndex()
    const next = setActive(current, id)
    await this.writeIndex(next)
  }

  async setDiscipline(id: string, discipline: Discipline): Promise<void> {
    const current = await this.getIndex()
    const next = setDiscipline(current, id, discipline)
    await this.writeIndex(next)
  }

  /**
   * Rename a competition in the list, which is where every part of the app reads
   * the name, and in the editor's session, which is used to rebuild a lost list.
   */
  async rename(id: string, name: string): Promise<void> {
    const next = renameCompetition(await this.getIndex(), id, name)
    await this.writeIndex(next)
    // Best effort, as in the Windows app: a session that is missing or damaged
    // must not fail the rename, and a damaged one is left as it is.
    try {
      const dir = await this.storage!.getDirectoryHandle(this.competitionsDir!, id, { create: false })
      // The editor may be saving the same file in another tab.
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

  /**
   * How far the competition is, from the files of both apps. Never rejects: the
   * summary is a help on the way to an app, not a condition for opening it.
   */
  async getProgress(id: string): Promise<CompetitionProgress> {
    await this.initialize()
    const storage = this.storage!
    const folder = (parent: DirectoryHandle, name: string) => storage.getDirectoryHandle(parent, name, { create: false })
    /** `missing` is a competition in which that app was not opened yet, hence `{}`. */
    const read = async (path: string[]): Promise<unknown> => {
      try {
        const dir = await path.reduce(async (parent, name) => folder(await parent, name), folder(this.competitionsDir!, id))
        const result = await storage.readJSONResult<unknown>(dir, 'session.json')
        return result.status === 'ok' ? result.data : result.status === 'missing' ? {} : null
      } catch (e) {
        return (e as { name?: string } | null)?.name === 'NotFoundError' ? {} : null
      }
    }
    const [mapSession, editorSession] = await Promise.all([read(['corridors']), read([])])
    const editor = editorProgress(editorSession)
    return { map: mapProgress(mapSession), editor, thumbs: await this.readThumbs(id, editor?.photoIds ?? []) }
  }

  /** The small pictures the apps have already made; photos without one are skipped. */
  private async readThumbs(id: string, photoIds: string[]): Promise<Blob[]> {
    if (photoIds.length === 0) return []
    try {
      const dir = await this.storage!.getDirectoryHandle(this.competitionsDir!, id, { create: false })
      const photos = await this.storage!.getDirectoryHandle(dir, 'photos', { create: false })
      const thumbs = await Promise.all(
        photoIds.map((photoId) => this.storage!.getPhotoThumb(photos, photoId).catch(() => null)),
      )
      return thumbs.filter((blob): blob is Blob => blob !== null)
    } catch {
      return []
    }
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
