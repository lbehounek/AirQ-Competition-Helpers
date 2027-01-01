/**
 * Regression suite for STO-N02, SEC-N01, ARC-N02, PAR-MC-N03, PAR-PH-N10,
 * PAR-MC-N04 and the ghost entries of PAR-PH-04 (2026-12-23).
 *
 * The code runs against the REAL browser storage implementation over an
 * in-memory OPFS, so "damaged" and "unreadable" are produced by the bytes and by
 * the browser's errors, not by a stub that returns the expected answer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  MemoryDirectory,
  installOpfs,
} from '../../shared-storage/__tests__/support/inMemoryOpfs.ts';
import { OPFSStorage } from '../../shared-storage/src/opfsStorage.ts';
import {
  COMPETITIONS_INDEX_BACKUP_FILE,
  COMPETITIONS_INDEX_FILE,
  CompetitionsIndexUnavailableError,
  countPhotosOnSheets,
  findCompetition,
  loadCompetitionsIndex,
  loadCompetitionsIndexToShow,
  saveCompetitionsIndex,
} from '../src/index.ts';

const NOW = '2026-12-23T10:00:00.000Z';
const DAMAGED_COPY = 'competitions-index.damaged-2026-12-23T10-00-00-000Z.json';

const RALLY = 'comp-1790000000000-aaaaaa';
const PRECISION = 'comp-1795000000000-bbbbbb';

let root;
let storage;
let location;
let uninstall;

/** session.json as Photo Helper stores it, reduced to what the rebuild reads. */
const session = (name, updatedAt, photos) =>
  JSON.stringify({
    competition_name: name,
    createdAt: '2026-11-01T08:00:00.000Z',
    updatedAt,
    sets: {
      set1: { photos: Array.from({ length: photos[0] }, (_, i) => ({ id: `a${i}` })) },
      set2: { photos: Array.from({ length: photos[1] }, (_, i) => ({ id: `b${i}` })) },
    },
  });

const entry = (id, name, over = {}) => ({
  id,
  name,
  discipline: 'rally',
  createdAt: '2026-11-01T08:00:00.000Z',
  lastModified: '2026-11-02T08:00:00.000Z',
  photoCount: 0,
  isActive: false,
  ...over,
});

const load = () => loadCompetitionsIndex(storage, location, { now: NOW });
const stored = async (name = COMPETITIONS_INDEX_FILE) => {
  const text = await root.text(name);
  return text === null ? null : JSON.parse(text);
};

beforeEach(async () => {
  root = new MemoryDirectory();
  uninstall = installOpfs(async () => root);
  storage = new OPFSStorage();
  const handles = await storage.init();
  location = {
    root: handles.root,
    competitionsDir: await storage.getDirectoryHandle(handles.root, 'competitions', { create: true }),
  };
});

afterEach(() => {
  uninstall();
  vi.restoreAllMocks();
});

/** Two competitions with data on disk; the precision one was edited last. */
async function putTwoCompetitions() {
  await root.putText(`competitions/${RALLY}/session.json`, session('Plzeň', '2026-11-05T08:00:00.000Z', [2, 1]));
  await root.putText(`competitions/${PRECISION}/session.json`, session('Brno', '2026-11-09T08:00:00.000Z', [4, 0]));
}

describe('loadCompetitionsIndex: a damaged index (STO-N02 / SEC-N01 / ARC-N02)', () => {
  it.each([
    ['truncated', '{"competitions":[{"id":"comp-179'],
    ['zero-length', ''],
    ['not an index', '"hello"'],
    ['without a list', '{"competitions":{}}'],
  ])('rebuilds a %s index from the directories and keeps the damaged file', async (_kind, text) => {
    await putTwoCompetitions();
    await root.putText(COMPETITIONS_INDEX_FILE, text);

    const { index, recovery } = await load();

    expect(index.competitions.map((c) => [c.id, c.name, c.photoCount])).toEqual([
      [PRECISION, 'Brno', 4],
      [RALLY, 'Plzeň', 3],
    ]);
    expect(index.activeCompetitionId).toBe(PRECISION);
    expect(index.competitions.map((c) => c.isActive)).toEqual([true, false]);
    expect(recovery).toMatchObject({ cause: 'damaged', damagedCopy: DAMAGED_COPY, competitionCount: 2 });

    // Unparsable text is kept as a JSON string, parsed content as it was.
    const copy = JSON.parse(await root.text(DAMAGED_COPY));
    expect([copy, JSON.stringify(copy)]).toContain(text);
    expect(await stored()).toEqual(index);
    // The repair is done once; the next load is clean.
    expect(await load()).toEqual({ index, recovery: null });
  });

  it('restores disciplines and the open competition from the backup (PAR-MC-N04)', async () => {
    await putTwoCompetitions();
    const good = {
      competitions: [entry(RALLY, 'Plzeň', { isActive: true }), entry(PRECISION, 'Brno', { discipline: 'precision' })],
      activeCompetitionId: RALLY,
      version: 1,
    };
    await saveCompetitionsIndex(storage, location, good);
    await root.putText(COMPETITIONS_INDEX_FILE, '{"compet');

    const { index, recovery } = await load();

    expect(index.competitions.find((c) => c.id === PRECISION)?.discipline).toBe('precision');
    expect(index.activeCompetitionId).toBe(RALLY);
    expect(recovery?.unknownDiscipline).toEqual([]);
  });

  it('names the competitions whose discipline is recorded nowhere', async () => {
    await putTwoCompetitions();
    // Map Corridors writes `rally` into every session it creates, so it proves
    // nothing; `precision` can only come from a choice.
    await root.putText(`competitions/${RALLY}/corridors/session.json`, '{"discipline":"rally"}');
    await root.putText(`competitions/${PRECISION}/corridors/session.json`, '{"discipline":"precision"}');
    await root.putText(COMPETITIONS_INDEX_FILE, '');

    const { index, recovery } = await load();

    expect(index.competitions.find((c) => c.id === PRECISION)?.discipline).toBe('precision');
    expect(index.competitions.find((c) => c.id === RALLY)).not.toHaveProperty('discipline');
    expect(recovery?.unknownDiscipline).toEqual(['Plzeň']);
  });

  it('does not count a cell left without a photo on purpose (2026-12-31)', async () => {
    const sets = { set1: { photos: [{ id: 'a' }, { id: 'none', isPlaceholder: true }, { id: 'b' }] }, set2: { photos: [{ id: 'none2', isPlaceholder: true }] } };
    expect(countPhotosOnSheets(sets)).toBe(2);
    for (const broken of [undefined, null, {}, { set1: 5, set2: { photos: 'x' } }]) expect(countPhotosOnSheets(broken)).toBe(0);
    // The desktop list and the clean-up read the same number from the disk.
    await root.putText(`competitions/${RALLY}/session.json`, JSON.stringify({ competition_name: 'Plzeň', sets }));
    expect((await load()).index.competitions).toMatchObject([{ id: RALLY, photoCount: 2 }]);
  });

  it('recovers a single malformed entry and leaves the good ones as they are', async () => {
    await putTwoCompetitions();
    const good = entry(RALLY, 'Moje jméno', { photoCount: 7, isActive: true });
    await root.putText(
      COMPETITIONS_INDEX_FILE,
      JSON.stringify({
        competitions: [good, { id: PRECISION, name: { broken: true }, discipline: 'precision' }],
        activeCompetitionId: RALLY,
        version: 1,
      }),
    );

    const { index } = await load();

    expect(index.competitions.find((c) => c.id === RALLY)).toEqual(good);
    expect(index.competitions.find((c) => c.id === PRECISION)).toMatchObject({
      name: 'Brno',
      discipline: 'precision',
    });
  });

  it('lists a competition whose own session is damaged instead of hiding it', async () => {
    await root.putText(`competitions/${RALLY}/session.json`, '{"competition_na');
    await root.putText(COMPETITIONS_INDEX_FILE, '');
    const { index } = await load();
    expect(index.competitions).toMatchObject([
      { id: RALLY, name: RALLY, createdAt: new Date(1790000000000).toISOString() },
    ]);
  });
});

describe('loadCompetitionsIndex: a missing or empty index', () => {
  it('creates an empty index in a fresh storage without a notice', async () => {
    expect(await load()).toEqual({
      index: { competitions: [], activeCompetitionId: null, version: 1 },
      recovery: null,
    });
    expect((await stored())?.competitions).toEqual([]);
  });

  it.each([
    ['missing', null],
    // What the landing page itself wrote before this fix after a failed read.
    ['emptied', '{"competitions":[],"activeCompetitionId":null,"version":1}'],
  ])('rebuilds a %s index when competitions exist', async (_kind, text) => {
    await putTwoCompetitions();
    if (text !== null) await root.putText(COMPETITIONS_INDEX_FILE, text);
    const { index, recovery } = await load();
    expect(index.competitions).toHaveLength(2);
    expect(recovery).toMatchObject({ cause: 'missing', damagedCopy: null, competitionCount: 2 });
  });

  it('does not bring a deleted competition back from its emptied directory (PAR-PH-04)', async () => {
    await putTwoCompetitions();
    const competitionsDir = await root.getDirectoryHandle('competitions');
    // Deleting on the web empties the directory but cannot remove it.
    (await competitionsDir.getDirectoryHandle(RALLY)).children.clear();
    const { index } = await load();
    expect(index.competitions.map((c) => c.id)).toEqual([PRECISION]);
  });

  describe('a directory that only Map Corridors was opened for (review, 2026-12-23)', () => {
    /** What opening the map stores for a competition id without any data. */
    const openMap = (over = {}) => root.putText(
      `competitions/${RALLY}/corridors/session.json`,
      JSON.stringify({ discipline: 'rally', geojson: null, markers: [], groundMarkers: [], noGpsPhotos: [], ...over }),
    );
    const EMPTY = '{"competitions":[],"activeCompetitionId":null,"version":1}';

    it('does not bring the deleted competition back', async () => {
      // The last competition was deleted; an old tab or bookmark was opened then.
      await root.putText(COMPETITIONS_INDEX_FILE, EMPTY);
      await openMap();
      await root.putText(`competitions/${RALLY}/map-picks.json`, '{"picks":[]}');
      await (await (await root.getDirectoryHandle('competitions')).getDirectoryHandle(RALLY))
        .getDirectoryHandle('photos', { create: true });

      expect(await load()).toEqual({
        index: { competitions: [], activeCompetitionId: null, version: 1 },
        recovery: null,
      });
    });

    it.each([
      ['a route', { geojson: { type: 'FeatureCollection', features: [] } }],
      ['a photo on the map', { markers: [{ id: 'm' }] }],
      ['a ground marker', { groundMarkers: [{ id: 'g' }] }],
      ['a photo without a position', { noGpsPhotos: [{ photoId: 'p' }] }],
      ['a list of an unexpected type', { markers: { broken: true } }],
    ])('still recovers one whose map holds %s', async (_kind, over) => {
      await root.putText(COMPETITIONS_INDEX_FILE, EMPTY);
      await openMap(over);
      expect((await load()).index.competitions.map((c) => c.id)).toEqual([RALLY]);
    });

    it('still recovers one with the copy of a damaged map', async () => {
      await openMap();
      await root.putText(`competitions/${RALLY}/corridors/session.damaged-x.json`, '"{half"');
      expect((await load()).index.competitions.map((c) => c.id)).toEqual([RALLY]);
    });
  });

  it('keeps a competition that has photos but no session', async () => {
    await root.putText(`competitions/${RALLY}/photos/p1.jpg`, 'jpeg');
    expect((await load()).index.competitions.map((c) => c.id)).toEqual([RALLY]);
  });
});

describe('loadCompetitionsIndex: storage that cannot be read', () => {
  it('rejects and overwrites nothing when the index file cannot be read', async () => {
    await putTwoCompetitions();
    const original = JSON.stringify({ competitions: [entry(RALLY, 'Plzeň')], activeCompetitionId: RALLY, version: 1 });
    const file = await root.putText(COMPETITIONS_INDEX_FILE, original);
    file.readError = new DOMException('locked', 'NotReadableError');
    const before = [...root.children.keys()];

    await expect(load()).rejects.toBeInstanceOf(CompetitionsIndexUnavailableError);

    expect(await root.text(COMPETITIONS_INDEX_FILE)).toBe(original);
    expect([...root.children.keys()]).toEqual(before);

    // A retry after the lock is gone finds everything where it was.
    file.readError = null;
    expect((await load()).recovery).toBeNull();
  });

  // 2026-12-31: a session just being saved by the editor looked missing.
  it('keeps a competition whose session is being replaced while the list is rebuilt', async () => {
    (await root.putText(`competitions/${RALLY}/session.json`, session('Plzeň', '2026-12-01T08:00:00.000Z', [0, 0]))).swapsLeft = 2;
    expect((await load()).index.competitions.map((c) => c.name)).toEqual(['Plzeň']);
    // For ever: still listed, only its name is not known.
    root.children.delete(COMPETITIONS_INDEX_FILE);
    (await root.putText(`competitions/${RALLY}/session.json`, '{}')).swapsLeft = Infinity;
    expect((await load()).index.competitions.map((c) => c.id)).toEqual([RALLY]);
  });

  it('does not rebuild a list that is only being replaced', async () => {
    const index = { competitions: [entry(RALLY, 'Plzeň')], activeCompetitionId: RALLY, version: 1 };
    (await root.putText(COMPETITIONS_INDEX_FILE, JSON.stringify(index))).swapsLeft = 2;
    expect(await load()).toEqual({ index, recovery: null });
  });

  it('does not mistake "could not list the directories" for "no competitions"', async () => {
    await putTwoCompetitions();
    await root.putText(COMPETITIONS_INDEX_FILE, '{"compet');
    (await root.getDirectoryHandle('competitions')).listError = new DOMException('gone', 'InvalidStateError');

    await expect(load()).rejects.toBeInstanceOf(CompetitionsIndexUnavailableError);
    expect(await root.text(COMPETITIONS_INDEX_FILE)).toBe('{"compet');
  });

  it('leaves the damaged index in place when its copy cannot be stored', async () => {
    await putTwoCompetitions();
    await root.putText(COMPETITIONS_INDEX_FILE, '{"compet');
    vi.spyOn(storage, 'writeJSON').mockRejectedValue(new DOMException('full', 'QuotaExceededError'));

    await expect(load()).rejects.toBeInstanceOf(CompetitionsIndexUnavailableError);
    expect(await root.text(COMPETITIONS_INDEX_FILE)).toBe('{"compet');
  });
});

describe('the backup of the index', () => {
  it('is created on the first load of an installation that has none', async () => {
    const index = { competitions: [entry(PRECISION, 'Brno', { discipline: 'precision' })], activeCompetitionId: PRECISION, version: 1 };
    await root.putText(COMPETITIONS_INDEX_FILE, JSON.stringify(index));
    await load();
    expect(await stored(COMPETITIONS_INDEX_BACKUP_FILE)).toEqual(index);
  });

  it('does not turn a successful save into a failed one when it cannot be written', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const writeJSON = storage.writeJSON.bind(storage);
    vi.spyOn(storage, 'writeJSON').mockImplementation(async (dir, name, data) => {
      if (name === COMPETITIONS_INDEX_BACKUP_FILE) throw new Error('quota');
      return writeJSON(dir, name, data);
    });
    const index = { competitions: [entry(RALLY, 'Plzeň')], activeCompetitionId: RALLY, version: 1 };
    await expect(saveCompetitionsIndex(storage, location, index)).resolves.toBeUndefined();
    expect(await stored()).toEqual(index);
  });
});

// 2026-12-31: a tab that hung with the lock kept everybody out of a list in perfect order.
describe('loadCompetitionsIndexToShow', () => {
  const index = { competitions: [entry(RALLY, 'Plzeň')], activeCompetitionId: RALLY, version: 1 };
  const busy = vi.fn(async () => { throw new Error('busy'); });
  const free = vi.fn((run) => run());
  beforeEach(() => { vi.clearAllMocks(); });

  it('reads an intact list without the lock and writes nothing', async () => {
    await saveCompetitionsIndex(storage, location, index);
    const write = vi.spyOn(storage, 'writeJSON');
    expect(await loadCompetitionsIndexToShow(storage, location, busy)).toEqual({ index, recovery: null });
    expect(busy).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it.each([
    ['cut short', JSON.stringify(index).slice(0, -1)],
    ['just being created', ''],
    ['with an unusable entry', JSON.stringify({ ...index, competitions: [...index.competitions, { id: 1 }] })],
    ['empty', JSON.stringify({ ...index, competitions: [] })],
    ['missing', null],
  ])('asks for the lock when the list is %s, and changes nothing without it', async (_kind, text) => {
    if (text !== null) await root.putText(COMPETITIONS_INDEX_FILE, text);
    await expect(loadCompetitionsIndexToShow(storage, location, busy)).rejects.toThrow('busy');
    expect(busy).toHaveBeenCalledTimes(1);
    expect(await root.text(COMPETITIONS_INDEX_FILE)).toBe(text);
  });

  it('repairs a damaged list inside the lock', async () => {
    await putTwoCompetitions();
    await root.putText(COMPETITIONS_INDEX_FILE, '{"compet');
    const loaded = await loadCompetitionsIndexToShow(storage, location, free);
    expect(free).toHaveBeenCalledTimes(1);
    expect(loaded.recovery).toMatchObject({ cause: 'damaged', competitionCount: 2 });
  });

  it('makes a missing backup inside the lock, from the list as it is then', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await root.putText(COMPETITIONS_INDEX_FILE, JSON.stringify(index));
    expect((await loadCompetitionsIndexToShow(storage, location, busy)).index).toEqual(index);
    expect(await root.text(COMPETITIONS_INDEX_BACKUP_FILE)).toBeNull();

    const newer = { ...index, competitions: [entry(RALLY, 'Plzeň 2027')] };
    const late = async (run) => { await root.putText(COMPETITIONS_INDEX_FILE, JSON.stringify(newer)); return run(); };
    await loadCompetitionsIndexToShow(storage, location, late);
    await vi.waitFor(async () => expect(await stored(COMPETITIONS_INDEX_BACKUP_FILE)).toEqual(newer));
  });
});

// 2026-12-28: Photo Placement had no name of the competition on the web.
describe('findCompetition', () => {
  it('finds one entry of the list', async () => {
    await saveCompetitionsIndex(storage, location, { version: 1, activeCompetitionId: RALLY, competitions: [entry(RALLY, 'Plzeň'), entry(PRECISION, 'Brno')] });
    expect((await findCompetition(storage, location.root, PRECISION))?.name).toBe('Brno');
    expect(await findCompetition(storage, location.root, 'comp-unknown')).toBeNull();
  });
  it('answers null and writes nothing when the list is damaged or missing', async () => {
    await putTwoCompetitions();
    expect(await findCompetition(storage, location.root, RALLY)).toBeNull();
    expect(await root.text(COMPETITIONS_INDEX_FILE)).toBeNull();
    await root.putText(COMPETITIONS_INDEX_FILE, '{"compet');
    expect(await findCompetition(storage, location.root, RALLY)).toBeNull();
    expect(await root.text(COMPETITIONS_INDEX_FILE)).toBe('{"compet');
  });
});
