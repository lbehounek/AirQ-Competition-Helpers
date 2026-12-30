// The list of competitions, as the editor uses it.
//
// WHY its own module (STO-10, 2026-12-29): the editor used to read the list, change
// it and write the whole file back on its own, while the start page, another tab or
// the main process of the Windows app did the same. Of two changes made at once one
// was lost. Now every change is one step for everybody else:
//  - web: read, changed and written under the lock shared by all pages;
//  - Windows: the main process owns the file and the editor only asks it.
//
// LOCKS: the lock of the list is always the last one taken (docs/PERSISTENCE.md).
// Nothing in here may ask for a competition's lock while it holds the list.
import {
  initStorage,
  withIndexLock,
  type DirectoryHandle,
  type SafeReadStorage,
} from '@airq/shared-storage';
import type { ElectronBridge } from '@airq/shared-platform';
// By path, not as `@airq/competitions`: see TECH_DEBT #22.
import { loadCompetitionsIndex, saveCompetitionsIndex, type IndexLocation } from '../../../competitions/src/indexStore';
import { addCompetition, createMetadata, setActive } from '../../../competitions/src/ops';
import type { CompetitionMetadata, CompetitionsIndex } from '../types/competition';
import type { Discipline } from '../utils/parseDiscipline';

/** Everything the editor does with the list. */
export interface CompetitionsList {
  /** The list as it is now. Rejects, with nothing changed, when it cannot be read. */
  load(): Promise<CompetitionsIndex>;
  /**
   * Add a competition and make it the open one. `write` stores its files; when it
   * fails, the competition is not in the list afterwards.
   */
  create(name: string, discipline: Discipline, write: (id: string) => Promise<void>): Promise<CompetitionMetadata>;
  /** Make a listed competition the one opened by default. Rejects for an unknown id. */
  setActive(id: string): Promise<void>;
  /**
   * The competition was saved and now has this many photos on its sheets. Does
   * nothing when it is not in the list any more.
   *
   * The name is deliberately not reported. Only the start page renames, and an
   * editor that was open meanwhile would put the old name back (2026-12-28).
   */
  reportSaved(id: string, photoCount: number): Promise<void>;
}

/** The list kept in the browser. */
export function createWebList(getStorage: () => Promise<SafeReadStorage> = initStorage): CompetitionsList {
  /** Storage and the place of the list in it. */
  const open = async (): Promise<{ storage: SafeReadStorage; location: IndexLocation<DirectoryHandle> }> => {
    const storage = await getStorage();
    const { root } = await storage.init();
    const competitionsDir = await storage.getDirectoryHandle(root, 'competitions', { create: true });
    return { storage, location: { root, competitionsDir } };
  };

  /** Read the list; the caller holds its lock, because reading may repair it. */
  const read = async ({ storage, location }: Awaited<ReturnType<typeof open>>): Promise<CompetitionsIndex> => {
    const { index, recovery } = await loadCompetitionsIndex(storage, location);
    if (recovery) console.warn('The list of competitions was rebuilt from their folders:', recovery);
    return index;
  };

  const load = async () => {
    const place = await open();
    return withIndexLock(() => read(place));
  };

  /** Apply `change` to the list, with nobody else reading or writing in between. */
  const change = async (apply: (index: CompetitionsIndex) => CompetitionsIndex): Promise<void> => {
    const place = await open();
    await withIndexLock(async () => {
      const index = await read(place);
      const next = apply(index);
      if (next !== index) await saveCompetitionsIndex(place.storage, place.location, next);
    });
  };

  return {
    load,
    setActive: (id) => change((index) => setActive(index, id)),
    reportSaved: (id, photoCount) => change((index) => (
      index.competitions.some((c) => c.id === id)
        ? {
            ...index,
            competitions: index.competitions.map((c) => (
              c.id === id ? { ...c, photoCount, lastModified: new Date().toISOString() } : c)),
          }
        : index)),
    async create(name, discipline, write) {
      // First, because it rejects when the list cannot be read: files written then
      // would belong to a competition that no list mentions.
      await load();
      const entry = createMetadata({ name, discipline });
      // Outside the lock of the list: photos taken over from an old version can
      // take long, and nobody else could open their list meanwhile.
      await write(entry.id);
      // An empty list is compared with the folders when it is read, and ours exists
      // by now. Without the filter the first competition was listed twice (STO-14).
      await change((index) => addCompetition(
        { ...index, competitions: index.competitions.filter((c) => c.id !== entry.id) }, entry));
      return { ...entry, isActive: true };
    },
  };
}

/**
 * The calls the editor needs. Renaming and the choice of the discipline belong to the
 * start page and stay out of this type; `delete` is only for taking back a competition
 * the editor has just failed to create.
 */
type DesktopApi = Pick<ElectronBridge['competitions'], 'list' | 'create' | 'setActive' | 'delete' | 'reportSaved'>;

/** The list of the Windows app. The main process reads and writes it. */
export function createDesktopList(getApi: () => DesktopApi | undefined): CompetitionsList {
  /** The bridge at the time of a call. */
  const api = (): DesktopApi => {
    const competitions = getApi();
    if (!competitions?.list) throw new Error('The list of competitions is not available');
    return competitions;
  };
  return {
    load: async () => api().list(),
    setActive: async (id) => { await api().setActive(id); },
    reportSaved: async (id, photoCount) => { await api().reportSaved(id, photoCount); },
    async create(name, discipline, write) {
      // The main process gives the id and creates the folder with an empty session,
      // which `write` then replaces.
      const entry = await api().create(name, undefined, discipline);
      try {
        await write(entry.id);
      } catch (err) {
        // Left in the list, an empty competition would stop the next start from
        // taking over the photos of the old version again.
        await api().delete(entry.id).catch((e: unknown) => console.warn('Removing the unfinished competition failed:', e));
        throw err;
      }
      return entry;
    },
  };
}

const web = createWebList();
const desktop = createDesktopList(() => window.electronAPI?.competitions);

/** The list of the platform this page runs on. Asked at each use: tests change it. */
export const competitionsList = (): CompetitionsList => (window.electronAPI?.isElectron ? desktop : web);
