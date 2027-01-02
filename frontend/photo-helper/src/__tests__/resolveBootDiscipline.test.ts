import { afterEach, describe, it, expect, vi } from 'vitest';
import { resetStorage } from '@airq/shared-storage';
import { resolveBoot,
  resolveBootDiscipline, readPersistedDiscipline } from '../utils/resolveBootDiscipline';

/**
 * The boot-time fallback that stops a precision competition being laid out as
 * a rally when the URL carries no `?discipline=`. Storage is injected rather
 * than module-mocked, matching the DI shape `syncMapPicksOnce` already uses.
 */

type Dir = { path: string };

/** Records how it was probed, so the read-only contract can be asserted. */
class FakeStorage {
  createFlags: (boolean | undefined)[] = [];
  // Plain fields rather than constructor parameter properties: this package
  // compiles with `erasableSyntaxOnly`, which rejects that shorthand.
  private readonly tree: Record<string, unknown>;
  private readonly missing: string | null;

  constructor(tree: Record<string, unknown> = {}, missing: string | null = null) {
    this.tree = tree;
    this.missing = missing;
  }

  async init() { return { root: { path: '/root' } as Dir }; }

  async getDirectoryHandle(parent: Dir, name: string, opts?: { create?: boolean }) {
    this.createFlags.push(opts?.create);
    if (this.missing === name) throw new Error(`no such directory: ${name}`);
    return { path: `${parent.path}/${name}` } as Dir;
  }

  async readJSON<T>(dir: Dir, name: string): Promise<T | null> {
    return (this.tree[`${dir.path}/${name}`] as T) ?? null;
  }

  async readJSONResult(dir: Dir, name: string) {
    const data = this.tree[`${dir.path}/${name}`];
    return data === undefined ? { status: 'missing' } : { status: 'ok', data };
  }
}

/** The list of competitions, as the start page writes it, next to the session of the map. */
const withList = (discipline: unknown, onMap?: string) => new FakeStorage({
  '/root/competitions-index.json': {
    version: 1, activeCompetitionId: 'c1',
    competitions: [
      { id: 'other', name: 'Jiná', createdAt: '2026-12-01T00:00:00Z', lastModified: '2026-12-01T00:00:00Z', discipline: 'rally' },
      { id: 'c1', name: 'Závod', createdAt: '2026-12-01T00:00:00Z', lastModified: '2026-12-01T00:00:00Z', ...(discipline === undefined ? {} : { discipline }) },
    ],
  },
  ...(onMap ? { '/root/competitions/c1/corridors/session.json': { discipline: onMap } } : {}),
});

const withSession = (competitionId: string, session: unknown) => new FakeStorage({
  [`/root/competitions/${competitionId}/corridors/session.json`]: session,
});

describe('readPersistedDiscipline', () => {
  it('reads the discipline map-corridors persisted for the competition', async () => {
    const storage = withSession('c1', { discipline: 'precision' });
    await expect(readPersistedDiscipline('c1', storage as never)).resolves.toBe('precision');
  });

  it('never creates directories while probing', async () => {
    // A read-only boot probe must not materialise a competition directory for
    // an id that does not exist.
    const storage = withSession('c1', { discipline: 'rally' });
    await readPersistedDiscipline('c1', storage as never);
    expect(storage.createFlags.every((f) => f === false)).toBe(true);
  });

  it('returns null when the competition has no corridors session yet', async () => {
    // Common and expected: the competition was created in the editor and never
    // opened on the map.
    const storage = new FakeStorage({}, 'corridors');
    await expect(readPersistedDiscipline('c1', storage as never)).resolves.toBeNull();
  });

  it('returns null for a corrupt or unknown persisted value', async () => {
    for (const bad of ['Precision', '', 42, null, undefined, {}]) {
      const storage = withSession('c1', { discipline: bad });
      await expect(readPersistedDiscipline('c1', storage as never)).resolves.toBeNull();
    }
  });

  it('returns null when storage is unavailable instead of throwing', async () => {
    // Private browsing / OPFS blocked. The editor must still boot.
    const broken = { init: async () => { throw new Error('no storage'); } };
    await expect(readPersistedDiscipline('c1', broken as never)).resolves.toBeNull();
  });
});

describe('resolveBootDiscipline', () => {
  afterEach(() => {
    delete (window as { electronAPI?: unknown }).electronAPI;
    resetStorage();
  });

  // 2026-12-30: an address from before a change on the start page (a bookmark, the page
  // behind the Back button) opened the editor with the labels and sheets of the other one.
  it.each([['precision', 'rally'], ['rally', 'precision']] as const)('the list (%s) wins over the address (%s) and the map', async (listed, old) => {
    await expect(
      resolveBootDiscipline(`?competitionId=c1&discipline=${old}`, withList(listed, old) as never),
    ).resolves.toBe(listed);
  });

  it.each([['no record', undefined], ['nonsense', 42]])('a list with %s changes nothing: the address, then the map', async (_name, listed) => {
    const storage = withList(listed, 'precision');
    await expect(resolveBootDiscipline('?competitionId=c1&discipline=rally', storage as never)).resolves.toBe('rally');
    await expect(resolveBootDiscipline('?competitionId=c1', storage as never)).resolves.toBe('precision');
    expect(storage.createFlags.every((f) => f === false)).toBe(true);
  });

  // 2026-12-30: a shortened bookmark opened the active precision competition as a rally.
  it.each(['', '?discipline=rally'])('an address without a competition (%s) has the discipline of the one it opens', async (search) => {
    await expect(resolveBootDiscipline(search, withList('precision') as never)).resolves.toBe('precision');
  });

  it('an address without a competition falls back to the map of the one it opens', async () => {
    await expect(resolveBootDiscipline('', withList(undefined, 'precision') as never)).resolves.toBe('precision');
  });

  it('a list that cannot be read leaves it to the address', async () => {
    const broken = { init: async () => { throw new Error('no storage'); } };
    await expect(resolveBootDiscipline('?competitionId=c1&discipline=precision', broken as never)).resolves.toBe('precision');
  });

  it('Windows: takes a valid URL param without touching storage at all', async () => {
    // The main process has just written it there from the same list.
    (window as { electronAPI?: unknown }).electronAPI = { isElectron: true };
    resetStorage();
    const storage = withList('rally');
    const init = vi.spyOn(storage, 'init');
    await expect(
      resolveBootDiscipline('?competitionId=c1&discipline=precision', storage as never),
    ).resolves.toBe('precision');
    expect(init, 'storage must not be probed on the fast path').not.toHaveBeenCalled();
  });

  it('falls back to the persisted session when the param is absent', async () => {
    const storage = withSession('c1', { discipline: 'precision' });
    await expect(resolveBootDiscipline('?competitionId=c1', storage as never)).resolves.toBe('precision');
  });

  // Until 2027-01-02 an unknown value fell back to the session of the map, and without one to rally:
  // a competition of a later version of the app opened with the letters and sheets of a rally.
  it('says that the competition is from a newer version when the address names an unknown discipline', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const storage = withSession('c1', { discipline: 'precision' });
    await expect(resolveBoot('?competitionId=c1&discipline=Precision', storage as never)).resolves.toBe('newer-version');
    // Nobody may take the session's discipline for it.
    await expect(resolveBootDiscipline('?competitionId=c1&discipline=Precision', storage as never)).resolves.toBeNull();
    // The QA signal for launcher drift is preserved.
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });

  it('says the same when the list names one, whatever the address and the session say', async () => {
    const storage = withList('glider', 'rally');
    await expect(resolveBoot('?competitionId=c1&discipline=rally', storage as never)).resolves.toBe('newer-version');
  });

  it('a known discipline in the list outweighs an unknown one in an old address', async () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    await expect(resolveBoot('?competitionId=c1&discipline=glider', withList('precision') as never)).resolves.toBe('precision');
    spy.mockRestore();
  });

  it('returns null when there is no competition yet (nothing to get wrong)', async () => {
    const storage = withSession('c1', { discipline: 'precision' });
    await expect(resolveBootDiscipline('', storage as never)).resolves.toBeNull();
    expect(storage.createFlags).toEqual([]);
  });
});
