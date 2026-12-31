/**
 * The user's own decisions in the editor against the sync from the map.
 * Regressions of the second review of 2026-12-29, all seen on printed sheets:
 *
 *  1. a map photo removed in the editor came back at the export, twice even as FP
 *  2. a photo moved to the other sheet by hand was moved back, or dropped to Candidates
 *  3. the click that brought the window to the front printed an order nobody had seen
 *  4. a photo the map no longer marks as a turning point was printed as one, unasked
 *  5. letters of photos added in the editor shifted without a word
 *  STO-12, LPH-06: a photo deleted on the map lost its picture on the editor's sheet
 *
 * And of the third one, the same day:
 *
 *  7. a photo picked together with a changed split stayed in Candidates, unannounced
 *  8. a photo taken off the track sheet as a turning point was missing among those too
 *  9. a photo deleted on the map and put aside in Candidates disappeared with its file
 *
 * The real app, hooks and service run on a storage double; "the map" is its two
 * files, `map-picks.json` and `corridors/session.json`.
 */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach, beforeAll } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DirectoryHandle } from '@airq/shared-storage';
import { MAP_PICKS_FILENAME } from '@airq/shared-handoff';
import AppApi from '../AppApi';
import { AspectRatioProvider } from '../contexts/AspectRatioContext';
import { I18nProvider } from '../contexts/I18nContext';
import { LabelingProvider } from '../contexts/LabelingContext';
import { LayoutModeProvider } from '../contexts/LayoutModeContext';
import cs from '../locales/cs.json';
import { markTourSeen } from '../onboarding/photoHelperTour';
import { competitionService } from '../services/competitionService';
import { DRAG_PAYLOAD_MIME, serializeDragPayload } from '../utils/dragPayload';
import { setBootDiscipline } from '../utils/parseDiscipline';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import type { CompetitionsIndex } from '../types/competition';
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';
import { OpfsLikeStorage, installBlobUrls, makeGate, makeImageFile, openAllGates } from './support/opfsLikeStorage';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
const { generatePDF } = vi.hoisted(() => ({ generatePDF: vi.fn(async (...args: unknown[]) => { void args; }) }));
vi.mock('../utils/pdfGenerator', () => ({ generatePDF }));
// jsdom cannot draw; show what would be drawn into the photo instead.
vi.mock('../components/PhotoEditorApi', () => ({
  PhotoEditorApi: ({ photo, label }: { photo: ApiPhoto; label: string }) => <i data-testid="canvas">{`${photo.id}:${label}`}</i>,
}));

// Mounting the whole app takes seconds on a busy machine.
vi.setConfig({ testTimeout: 120_000 });
configure({ asyncUtilTimeout: 15_000 });

beforeEach(() => {
  storage = new OpfsLikeStorage();
  installBlobUrls(storage);
  resetCompetitionServiceCaches(competitionService);
  generatePDF.mockClear();
  window.localStorage.clear();
  window.localStorage.setItem('app-locale', 'cz');
  markTourSeen();
  window.matchMedia ??= ((query: string) => ({
    matches: false, media: query, onchange: null, addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => {
  openAllGates();
  cleanup();
  window.history.replaceState(null, '', '/');
  setBootDiscipline(null);
  vi.restoreAllMocks();
});

type Mode = ApiPhotoSession['mode'];
type Discipline = 'rally' | 'precision';
type SetKey = 'set1' | 'set2';
interface Pick { photoId: string; filename?: string; flag?: 'pick-track' | 'pick-turning'; set?: SetKey; label?: string; point?: number; pointLabel?: string }

const ROOT = { path: '/' } as DirectoryHandle;
const dirOf = (id: string) => ({ path: `/competitions/${id}` }) as DirectoryHandle;
const wait = (ms: number) => act(async () => { await new Promise(resolve => setTimeout(resolve, ms)); });

/** `'pm-1:C'` = a stored photo with the letter C. Its bytes are written by `store`. */
const photo = (spec: string, extra: Partial<ApiPhoto> = {}): ApiPhoto => {
  const [id, label = ''] = spec.split(':');
  return { id, sessionId: 's', url: '', filename: `${id}.jpg`, label, canvasState: makeCanvasState(), ...extra };
};
const sheets = (set1: ApiPhoto[] = [], set2: ApiPhoto[] = []) =>
  ({ set1: { title: '', photos: set1 }, set2: { title: '', photos: set2 } });

interface Stored {
  mode: Mode; discipline: Discipline;
  track?: ApiPhotoSession['sets']; turning?: ApiPhotoSession['sets']; tray?: ApiPhoto[];
  /** More fields of the stored session. */
  rest?: Partial<ApiPhotoSession>;
}
/** Store a competition with the files of all its photos, and address the page to it. */
async function store({ mode, discipline, track = sheets(), turning = sheets(), tray = [], rest }: Stored): Promise<string> {
  const { id } = await competitionService.createCompetition('Závod', {
    id: 's', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    mode, competition_name: 'Závod', sets: mode === 'track' ? track : turning, setsTrack: track, setsTurning: turning,
    candidates: { photos: tray }, ...rest,
  });
  const index = (await storage.readJSON<CompetitionsIndex>(ROOT, 'competitions-index.json'))!;
  await storage.writeJSON(ROOT, 'competitions-index.json', { ...index, competitions: index.competitions.map(c => ({ ...c, discipline })) });
  const all = [track, turning].flatMap(s => [...s.set1.photos, ...s.set2.photos]).concat(tray);
  await putFiles(id, all.map(p => p.id));
  window.history.replaceState(null, '', `/?${new URLSearchParams({ discipline, competitionId: id })}`);
  return id;
}
async function putFiles(id: string, photoIds: string[]) {
  const photosDir = await storage.getDirectoryHandle(dirOf(id), 'photos', { create: true });
  for (const photoId of photoIds) {
    if (!storage.hasPhoto(photosDir.path, photoId)) await storage.savePhotoFile(photosDir, photoId, makeImageFile(`${photoId}.jpg`));
  }
}
const hasFile = (id: string, photoId: string) => storage.hasPhoto(`${dirOf(id).path}/photos`, photoId);

/** What the map sends now: the files and the list of picks. */
async function sendFromMap(id: string, picks: Pick[], rest: object = {}) {
  await putFiles(id, picks.map(p => p.photoId));
  await storage.writeJSON(dirOf(id), MAP_PICKS_FILENAME, {
    version: 1, updatedAt: '2026-12-29T00:00:00.000Z', otherLabels: {}, markerLabels: [], ...rest,
    picks: picks.map(p => ({ filename: `${p.photoId}.jpg`, ...p })),
  });
}
/** Photos the map has, also those it does not send. */
async function mapHas(id: string, photoIds: string[]) {
  const corridors = await storage.getDirectoryHandle(dirOf(id), 'corridors', { create: true });
  await storage.writeJSON(corridors, 'session.json', { markers: photoIds.map(photoId => ({ id: photoId, photoId })), noGpsPhotos: [] });
}
const flagOf = (mode: Mode) => (mode === 'track' ? 'pick-track' as const : 'pick-turning' as const);
/** `count` picks of one kind, `pm-0`, `pm-1`, … in route order. */
const picks = (mode: Mode, count: number, set?: SetKey): Pick[] =>
  Array.from({ length: count }, (_, i) => ({ photoId: `pm-${i}`, flag: flagOf(mode), ...(set ? { set } : {}) }));

let mapReads = 0;
/** The whole editor, once its first sync with the map is over. */
async function openEditor() {
  mapReads = 0;
  storage.beforeRead = read => { if (read.kind === 'json' && read.name === MAP_PICKS_FILENAME) mapReads++; };
  const view = render(
    <I18nProvider><AspectRatioProvider><LabelingProvider><LayoutModeProvider><AppApi /></LayoutModeProvider></LabelingProvider></AspectRatioProvider></I18nProvider>,
  );
  await screen.findByTestId('tools-row');
  await waitFor(() => expect(mapReads).toBe(1));
  await wait(60);
  return view;
}
/** Close the page and open the same competition again. */
async function openAgain() {
  cleanup();
  resetCompetitionServiceCaches(competitionService);
  return openEditor();
}
/** The user comes back to the window of the editor; the map is read again. */
async function focusWindow() {
  const before = mapReads;
  await act(async () => { window.dispatchEvent(new Event('focus')); });
  await waitFor(() => expect(mapReads).toBe(before + 1));
  await wait(60);
}

const onDisk = async (id: string) => (await storage.readJSON<ApiPhotoSession>(dirOf(id), 'session.json'))!;
const ids = (list: ApiPhoto[] | undefined) => (list ?? []).map(p => p.id);
/** Ids on both sheets of the mode on screen, as stored. */
const onSheets = async (id: string) => { const { sets } = await onDisk(id); return [ids(sets.set1.photos), ids(sets.set2.photos)]; };
const inTray = async (id: string) => ids((await onDisk(id)).candidates?.photos);

const clickPdf = () => fireEvent.click(screen.getByRole('button', { name: cs.actions.generatePdf }));
/** `id:label` per sheet of the last PDF. */
const printed = () => generatePDF.mock.calls.at(-1)!.slice(0, 2).map(
  set => (set as ApiPhotoSession['sets']['set1']).photos.map(p => `${p.id}:${p.label}`));
const pdfMade = (times = 1) => waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(times));

/** The ✕ of a photo on a sheet: it goes back to Candidates (since 2026-12-31). */
const takeOffSheet = async (photoId: string) => {
  const tiles = screen.getAllByTestId('canvas');
  const index = tiles.findIndex(tile => tile.textContent!.startsWith(`${photoId}:`));
  fireEvent.click(screen.getAllByRole('button', { name: cs.photo.toCandidates })[index]);
  await waitFor(() => expect(screen.queryAllByTestId('canvas')).toHaveLength(tiles.length - 1));
  await wait(30);
};
/** A button under a photo in Candidates. */
const trayButton = async (photoId: string, name: string) => {
  let card: HTMLElement | null = await screen.findByTestId(`candidate-thumb-${photoId}`);
  while (card && !within(card).queryByRole('button', { name })) card = card.parentElement;
  fireEvent.click(within(card!).getByRole('button', { name }));
  await wait(60);
};
/** Remove a photo of a sheet for good: off the sheet, then the bin in Candidates. */
const removeFromSheet = async (photoId: string) => {
  await takeOffSheet(photoId);
  await trayButton(photoId, cs.candidates.delete);
  await waitFor(() => expect(screen.queryByTestId(`candidate-thumb-${photoId}`)).toBeNull());
};
/** Drag a photo from a sheet into Candidates. */
const dragToTray = async (photoId: string, setKey: SetKey) => {
  const payload = serializeDragPayload({ kind: 'slot', setKey, photoId, index: 0 });
  const tray = document.querySelector<HTMLElement>('[data-tour="tray"]')!.firstElementChild!;
  fireEvent.drop(tray, { dataTransfer: { types: [DRAG_PAYLOAD_MIME], getData: () => payload, files: [], items: [] } });
  await screen.findByTestId(`candidate-thumb-${photoId}`);
  await wait(30);
};

/** Drop a candidate on the cell of a photo, which it replaces. */
const dropOnPhoto = async (candidateId: string, placedId: string) => {
  const payload = serializeDragPayload({ kind: 'tray', photoId: candidateId });
  const canvas = screen.getAllByTestId('canvas').find(el => el.textContent!.startsWith(`${placedId}:`))!;
  fireEvent.drop(canvas, { dataTransfer: { types: [DRAG_PAYLOAD_MIME], getData: (type: string) => (type === DRAG_PAYLOAD_MIME ? payload : ''), files: [], items: [] } });
  await wait(30);
};

/** The one message about changes the map made on the sheets. */
const notice = () => screen.findByTestId('map-changes');
const noNotice = () => expect(screen.queryByTestId('map-changes')).toBeNull();
const confirmButton = () => screen.getByTestId('map-changes-confirm');
/** A real press: the button counts only one that began on it. */
const press = (button: HTMLElement) => { fireEvent.pointerDown(button); fireEvent.click(button); };
/** Read the message and confirm it, as slowly as a person does. */
async function confirmChanges() {
  await notice();
  await waitFor(() => expect(confirmButton()).toBeEnabled(), { timeout: 5_000 });
  press(confirmButton());
  await waitFor(noNotice);
}

const everySheet: Array<[Mode, Discipline]> = [
  ['track', 'rally'], ['track', 'precision'], ['turningpoint', 'rally'], ['turningpoint', 'precision'],
];

describe('1. a photo removed in the editor stays removed (2026-12-29)', () => {
  it.each(everySheet)('is not on the PDF, at the first click (%s, %s)', async (mode, discipline) => {
    const id = await store({ mode, discipline });
    await sendFromMap(id, picks(mode, 4));
    await openEditor();
    expect(await onSheets(id)).toEqual([['pm-0', 'pm-1', 'pm-2', 'pm-3'], []]);

    await removeFromSheet('pm-1');
    clickPdf();
    await pdfMade();
    expect(printed().flat().map(p => p.split(':')[0])).toEqual(['pm-0', 'pm-2', 'pm-3']);
    if (mode === 'turningpoint') expect(printed()[0]).toEqual(['pm-0:SP', 'pm-2:TP1', 'pm-3:FP']);
    if (mode === 'track' && discipline === 'rally') expect(printed()[0]).toEqual(['pm-0:A', 'pm-2:B', 'pm-3:C']);
    noNotice();
  });

  it('nor after coming back to the window, a change of the mode or a new opening', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, picks('track', 3));
    const view = await openEditor();
    await removeFromSheet('pm-1');
    await focusWindow();
    expect(await onSheets(id)).toEqual([['pm-0', 'pm-2'], []]);
    for (const mode of [cs.mode.turningpoint.name, cs.mode.track.name]) {
      fireEvent.click(screen.getByRole('button', { name: mode }));
      await wait(200);
    }
    expect(await onSheets(id)).toEqual([['pm-0', 'pm-2'], []]);
    view.unmount();
    resetCompetitionServiceCaches(competitionService);
    await openEditor();
    expect(await onSheets(id)).toEqual([['pm-0', 'pm-2'], []]);
    expect(await inTray(id)).toEqual([]);
  });

  it('removed from Candidates: does not wait there again, and says that it can be returned', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, picks('turningpoint', 10));
    await openEditor();
    await trayButton('pm-9', cs.candidates.delete);
    await focusWindow();
    expect(await inTray(id)).toEqual([]);
    expect(screen.getByTestId('removed-map-photos')).toHaveTextContent('pm-9.jpg');
    clickPdf();
    await pdfMade();
    expect(printed()[0].at(-1)).toBe('pm-8:FP');
  });

  it('the unused candidates deleted after the PDF do not come back either', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, picks('turningpoint', 10));
    await openEditor();
    clickPdf();
    fireEvent.click(await screen.findByRole('button', { name: cs.turningWaiting.exportAnyway }));
    fireEvent.click(await screen.findByRole('button', { name: 'Smazat 1 fotku' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await focusWindow();
    expect(await inTray(id)).toEqual([]);
    expect(hasFile(id, 'pm-9')).toBe(true);
  });

  it('comes back to Candidates with its edits by the button, and stays there', async () => {
    const edits = makeCanvasState({ brightness: 25, scale: 1.7 });
    // The only photo: with nothing on the sheets and in Candidates the line must still show.
    const id = await store({ mode: 'track', discipline: 'rally', track: sheets([photo('pm-0', { canvasState: edits })]) });
    await sendFromMap(id, picks('track', 1));
    await openEditor();
    await removeFromSheet('pm-0');
    fireEvent.click(within(await screen.findByTestId('removed-map-photos')).getByRole('button'));
    await screen.findByTestId('candidate-thumb-pm-0');
    expect(screen.queryByTestId('removed-map-photos')).toBeNull();
    await focusWindow();
    const [back] = (await onDisk(id)).candidates!.photos;
    expect(back).toMatchObject({ id: 'pm-0', canvasState: edits, flag: 'pick-track' });
    expect(await onSheets(id)).toEqual([[], []]);
    noNotice();
  });

  it('is forgotten once the map stops sending it, so choosing it there again brings it', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, picks('track', 3));
    await mapHas(id, ['pm-0', 'pm-1', 'pm-2']);
    await openEditor();
    await removeFromSheet('pm-1');
    await sendFromMap(id, picks('track', 3).filter(p => p.photoId !== 'pm-1'));
    await focusWindow();
    expect(screen.queryByTestId('removed-map-photos')).toBeNull();
    expect(hasFile(id, 'pm-1')).toBe(true); // Still on the map, only not chosen.
    await sendFromMap(id, picks('track', 3));
    await focusWindow();
    expect(await onSheets(id)).toEqual([['pm-0', 'pm-2', 'pm-1'], []]);
    await confirmChanges();
  });

  it('a damaged row of the map does not count as "no longer sent"', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, picks('track', 2));
    await openEditor();
    await removeFromSheet('pm-1');
    await sendFromMap(id, [picks('track', 1)[0], { photoId: 'pm-1', flag: 'nonsense' as 'pick-track' }]);
    await focusWindow();
    await sendFromMap(id, picks('track', 2));
    await focusWindow();
    expect(await onSheets(id)).toEqual([['pm-0'], []]);
  });
});

describe('2. a photo placed by hand stays where the user put it (2026-12-29)', () => {
  it('track, ten photos for set 1: the tenth sent to set 2 is printed there', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, picks('track', 10, 'set1'));
    await openEditor();
    await trayButton('pm-9', cs.candidates.sendToSet2);
    clickPdf();
    await pdfMade();
    expect(printed()[1]).toEqual(['pm-9:J']);
    expect(printed()[0]).toHaveLength(9);
    noNotice();
  });

  it('turning points, eleven for page 1: the eleventh sent to page 2 is printed there', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'rally' });
    await sendFromMap(id, picks('turningpoint', 11, 'set1'));
    await openEditor();
    await trayButton('pm-10', cs.candidates.sendToPage2);
    clickPdf();
    await pdfMade();
    expect(printed()[0].at(-1)).toBe('pm-9:TP9');
    expect(printed()[1]).toEqual(['pm-10:FP']);
  });

  it.each<Mode>(['track', 'turningpoint'])('moved from set 1 to set 2 through Candidates (%s)', async (mode) => {
    const id = await store({ mode, discipline: 'rally' });
    await sendFromMap(id, picks(mode, 3, 'set1'));
    const view = await openEditor();
    await dragToTray('pm-2', 'set1');
    await trayButton('pm-2', mode === 'track' ? cs.candidates.sendToSet2 : cs.candidates.sendToPage2);
    await focusWindow();
    clickPdf();
    await pdfMade();
    expect(printed().map(sheet => sheet.map(p => p.split(':')[0]))).toEqual([['pm-0', 'pm-1'], ['pm-2']]);
    view.unmount();
    resetCompetitionServiceCaches(competitionService);
    await openEditor();
    expect(await onSheets(id)).toEqual([['pm-0', 'pm-1'], ['pm-2']]);
  });

  it('but follows the map when the split there CHANGES', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'rally' });
    await sendFromMap(id, picks('turningpoint', 3, 'set1'));
    await openEditor();
    await sendFromMap(id, [...picks('turningpoint', 2, 'set1'), { ...picks('turningpoint', 3)[2], set: 'set2' }]);
    await focusWindow();
    expect(await onSheets(id)).toEqual([['pm-0', 'pm-1'], ['pm-2']]);
    expect(await notice()).toHaveTextContent('pm-2.jpg');
    clickPdf();
    await wait(200);
    expect(generatePDF).not.toHaveBeenCalled();
    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printed()).toEqual([['pm-0:SP', 'pm-1:TP1'], ['pm-2:FP']]);
  });

  it('is not taken off its sheet when the other one is full; it is reported until the user decides', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    const other = (i: number): Pick => ({ photoId: `pm-b${i}`, flag: 'pick-track', set: 'set2' });
    const full = Array.from({ length: 9 }, (_, i) => other(i));
    await sendFromMap(id, [...picks('track', 2, 'set1'), ...full]);
    await openEditor();
    await sendFromMap(id, [picks('track', 1, 'set1')[0], { ...picks('track', 2)[1], set: 'set2' }, ...full]);
    await focusWindow();
    expect((await onSheets(id))[0]).toEqual(['pm-0', 'pm-1']);
    expect(await inTray(id)).toEqual([]);
    expect(screen.getByTestId('blocked-map-moves')).toHaveTextContent('pm-1.jpg');
    noNotice(); // Nothing that is printed has changed.
    fireEvent.click(within(screen.getByTestId('blocked-map-moves')).getByRole('button'));
    await waitFor(() => expect(screen.queryByTestId('blocked-map-moves')).toBeNull());

    // Decided: it does not move later either, when there is room.
    await removeFromSheet('pm-b0');
    await focusWindow();
    expect((await onSheets(id))[0]).toEqual(['pm-0', 'pm-1']);
  });

  it('an old session takes the present state as what the map wanted', async () => {
    // pm-1 was put on set 2 by hand in an older version, which remembered nothing.
    const id = await store({ mode: 'track', discipline: 'rally', track: sheets([photo('pm-0')], [photo('pm-1')]) });
    await sendFromMap(id, picks('track', 2, 'set1'));
    await openEditor();
    expect(await onSheets(id)).toEqual([['pm-0'], ['pm-1']]);
    clickPdf();
    await pdfMade();
    expect(printed()).toEqual([['pm-0:A'], ['pm-1:B']]);
  });
});

describe('3. nothing unseen is printed (2026-12-29)', () => {
  const threeThenFour = async (discipline: Discipline) => {
    const id = await store({ mode: 'turningpoint', discipline });
    await sendFromMap(id, picks('turningpoint', 3));
    await openEditor();
    noNotice(); // The first sync of an opened editor is what the user is looking at.
    await sendFromMap(id, picks('turningpoint', 4));
    return id;
  };

  it.each<Discipline>(['precision', 'rally'])('the click that brings the window to the front does not print (%s)', async (discipline) => {
    await threeThenFour(discipline);
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await wait(120);
    clickPdf();
    await wait(300);
    expect(generatePDF).not.toHaveBeenCalled();
    expect(await notice()).toHaveTextContent('pm-3.jpg');
    // The old FP is TP2 now: that is the change that matters.
    expect(await notice()).toHaveTextContent('FP → TP2');
    clickPdf(); // Asking again is no confirmation.
    await wait(300);
    expect(generatePDF).not.toHaveBeenCalled();

    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printed()[0]).toEqual(['pm-0:SP', 'pm-1:TP1', 'pm-2:TP2', 'pm-3:FP']);
  });

  it('nor does a double click on the PDF button', async () => {
    await threeThenFour('precision');
    clickPdf();
    await wait(180);
    clickPdf();
    await wait(300);
    expect(generatePDF).not.toHaveBeenCalled();
    expect(await notice()).toBeInTheDocument();
  });

  it('a click that began before the change, or came too soon after it, does not confirm it', async () => {
    const id = await threeThenFour('precision');
    await focusWindow();
    await notice();
    expect(confirmButton()).toBeDisabled();
    press(confirmButton());
    expect(await notice()).toBeInTheDocument();

    await waitFor(() => expect(confirmButton()).toBeEnabled(), { timeout: 5_000 });
    fireEvent.pointerDown(confirmButton());
    await sendFromMap(id, picks('turningpoint', 5)); // Arrives between the press and the release.
    await focusWindow();
    await waitFor(() => expect(confirmButton()).toBeEnabled(), { timeout: 5_000 });
    fireEvent.click(confirmButton(), { detail: 1 });
    expect(await notice()).toHaveTextContent('pm-4.jpg');
    await confirmChanges();
  });

  it('the click that brings the window back with the message already there does not confirm it', async () => {
    await threeThenFour('precision');
    await focusWindow();
    await waitFor(() => expect(confirmButton()).toBeEnabled(), { timeout: 5_000 });
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    press(confirmButton());
    expect(await notice()).toBeInTheDocument();
    await confirmChanges();
  });

  it('one message for several changes; none for a sync without any', async () => {
    const id = await threeThenFour('precision');
    await focusWindow();
    await sendFromMap(id, picks('turningpoint', 5));
    await focusWindow();
    expect(screen.getAllByTestId('map-changes')).toHaveLength(1);
    // Compared with what the user saw last, not with the state in between.
    expect(await notice()).toHaveTextContent('FP → TP2');
    expect(await notice()).toHaveTextContent('pm-4.jpg');
    await confirmChanges();
    await focusWindow();
    await focusWindow();
    noNotice();
  });

  it('goes away by itself when the user takes the new photo off', async () => {
    await threeThenFour('precision');
    await focusWindow();
    await notice();
    await removeFromSheet('pm-3');
    await waitFor(noNotice);
    clickPdf();
    await pdfMade();
    expect(printed()[0]).toEqual(['pm-0:SP', 'pm-1:TP1', 'pm-2:FP']);
  });

  it('a PDF asked for during the first sync waits for the user as well', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision', turning: sheets([photo('pm-0'), photo('pm-1')]) });
    await sendFromMap(id, picks('turningpoint', 3));
    const gate = makeGate();
    storage.beforeRead = read => (read.kind === 'json' && read.name === MAP_PICKS_FILENAME ? gate.opened : undefined);
    render(
      <I18nProvider><AspectRatioProvider><LabelingProvider><LayoutModeProvider><AppApi /></LayoutModeProvider></LabelingProvider></AspectRatioProvider></I18nProvider>,
    );
    await screen.findByTestId('tools-row');
    await waitFor(() => expect(screen.getAllByTestId('canvas')).toHaveLength(2));
    clickPdf();
    await wait(30);
    gate.open();
    await notice();
    await wait(200);
    expect(generatePDF).not.toHaveBeenCalled();
    storage.beforeRead = null;
    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printed()[0]).toEqual(['pm-0:SP', 'pm-1:TP1', 'pm-2:FP']);
  });

  it('a change on the sheets that are not shown is announced when the user gets to them', async () => {
    const id = await store({ mode: 'track', discipline: 'rally', track: sheets([photo('own0')]) });
    await sendFromMap(id, picks('turningpoint', 2));
    await openEditor();
    await sendFromMap(id, picks('turningpoint', 3));
    await focusWindow();
    noNotice();
    clickPdf(); // The track sheet has not changed.
    await pdfMade();
    fireEvent.click(screen.getByRole('button', { name: cs.mode.turningpoint.name }));
    expect(await notice()).toHaveTextContent('pm-2.jpg');
    clickPdf();
    await wait(300);
    expect(generatePDF).toHaveBeenCalledTimes(1);
  });
});

describe('5. letters (2026-12-29)', () => {
  it('a photo added in the editor whose letter shifts needs a confirmation', async () => {
    const id = await store({ mode: 'track', discipline: 'rally', track: sheets([photo('own0'), photo('own1'), photo('pm-0:A')]) });
    const track = (labels: Record<string, string>): Pick[] => Object.entries(labels).map(([photoId, label]) => ({ photoId, flag: 'pick-track', label }));
    await sendFromMap(id, track({ 'pm-0': 'A' }));
    await openEditor();
    // Letter B is used on the map by a photo that is not here.
    await sendFromMap(id, track({ 'pm-0': 'A' }), { otherLabels: { 'pm-9': 'B' } });
    clickPdf();
    expect(await notice()).toHaveTextContent('B → C');
    await wait(200);
    expect(generatePDF).not.toHaveBeenCalled();
    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printed()[0]).toEqual(['own0:C', 'own1:D', 'pm-0:A']);
  });

  it('a changed letter of a map photo is shown, and needs none', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, [{ photoId: 'pm-0', flag: 'pick-track', label: 'A' }, { photoId: 'pm-1', flag: 'pick-track', label: 'B' }]);
    await openEditor();
    await sendFromMap(id, [{ photoId: 'pm-0', flag: 'pick-track', label: 'B' }, { photoId: 'pm-1', flag: 'pick-track', label: 'A' }]);
    await focusWindow();
    expect(screen.getAllByTestId('canvas').map(c => c.textContent)).toEqual(['pm-0:B', 'pm-1:A']);
    noNotice();
    clickPdf();
    await pdfMade();
    expect(printed()[0]).toEqual(['pm-0:B', 'pm-1:A']);
  });
});

describe('4. placed photos the map no longer marks as turning points (2026-12-29)', () => {
  it.each<Discipline>(['precision', 'rally'])('are asked about before the PDF (%s)', async (discipline) => {
    const id = await store({ mode: 'turningpoint', discipline });
    await sendFromMap(id, picks('turningpoint', 4));
    await openEditor();
    // pm-1 is a track photo now, pm-2 is not chosen at all.
    const [first, second, , last] = picks('turningpoint', 4);
    await sendFromMap(id, [first, { ...second, flag: 'pick-track', label: '1' }, last]);
    clickPdf();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('TP1: pm-1.jpg');
    expect(dialog).toHaveTextContent('TP2: pm-2.jpg');
    expect(dialog).not.toHaveTextContent('pm-0.jpg');
    expect(generatePDF).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: cs.turningWaiting.exportAnyway }));
    await pdfMade();
    expect(printed()[0]).toEqual(['pm-0:SP', 'pm-1:TP1', 'pm-2:TP2', 'pm-3:FP']);
  });

  it('a map that was never read says nothing about them', async () => {
    await store({ mode: 'turningpoint', discipline: 'precision', turning: sheets([photo('pm-0'), photo('own-1')]) });
    await openEditor();
    clickPdf();
    await pdfMade();
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('STO-12, LPH-06 (2026-12-29): the file of a photo goes with its last holder', () => {
  /** A map photo on the sheet that was deleted on the map; the file stayed for the editor. */
  const orphan = async (mode: Mode) => {
    const kept = sheets([photo('pm-0'), photo('pm-1')]);
    const id = await store({ mode, discipline: 'rally', ...(mode === 'track' ? { track: kept } : { turning: kept }) });
    await sendFromMap(id, picks(mode, 1));
    await mapHas(id, ['pm-0']);
    await openEditor();
    return id;
  };

  it.each<Mode>(['track', 'turningpoint'])('removed here when the map has no such photo any more: the file is freed (%s)', async (mode) => {
    const id = await orphan(mode);
    expect(hasFile(id, 'pm-1')).toBe(true);
    await removeFromSheet('pm-1');
    expect(screen.queryByTestId('removed-map-photos')).toBeNull(); // Undo returns it, not this line.
    // Undo can still bring it back, so the file goes only when the page opens again.
    await wait(100);
    expect(hasFile(id, 'pm-1')).toBe(true);
    await openAgain();
    await waitFor(() => expect(hasFile(id, 'pm-1')).toBe(false));
    // The one the map still has keeps its file, whatever happens here.
    await removeFromSheet('pm-0');
    await wait(100);
    expect(hasFile(id, 'pm-0')).toBe(true);
  });

  it('waiting in Candidates or removed here: freed when the map lets it go', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, picks('turningpoint', 10));
    await mapHas(id, picks('turningpoint', 10).map(p => p.photoId));
    await openEditor();
    await removeFromSheet('pm-0');
    // Deleted on the map: pm-0 is in the list of removed photos, pm-9 in Candidates.
    await mapHas(id, picks('turningpoint', 9).slice(1).map(p => p.photoId));
    await sendFromMap(id, picks('turningpoint', 9).slice(1));
    await focusWindow();
    await waitFor(() => expect([hasFile(id, 'pm-0'), hasFile(id, 'pm-9')]).toEqual([false, false]));
    expect(hasFile(id, 'pm-1')).toBe(true);
  });

  it('kept when the session of the map cannot be read', async () => {
    const id = await orphan('track');
    vi.spyOn(storage, 'readJSONResult').mockResolvedValue({ status: 'unreadable', reason: 'io', message: 'locked' });
    await removeFromSheet('pm-1');
    await wait(100);
    expect(hasFile(id, 'pm-1')).toBe(true);
  });

  it('kept when the map was started over: the copy of the damaged one may still be rescued', async () => {
    const id = await orphan('track');
    const corridors = await storage.getDirectoryHandle(dirOf(id), 'corridors');
    await storage.writeJSON(corridors, 'session.damaged-2026-12-29T10-00-00-000Z.json', 'broken');
    await removeFromSheet('pm-1');
    await wait(100);
    expect(hasFile(id, 'pm-1')).toBe(true);
  });

  it('stays on the sheet, has no letter from the map any more, and the PDF asks about it', async () => {
    const id = await store({ mode: 'track', discipline: 'rally', track: sheets([photo('pm-0:A'), photo('pm-1:B')]) });
    await sendFromMap(id, [{ photoId: 'pm-0', flag: 'pick-track', label: 'A' }]);
    await mapHas(id, ['pm-0']);
    await openEditor();
    expect(screen.getAllByTestId('canvas').map(c => c.textContent)).toEqual(['pm-0:A', 'pm-1:']);
    clickPdf();
    expect(await screen.findByRole('dialog')).toHaveTextContent('pm-1.jpg');
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('kept while the sheets of the other mode still have it', async () => {
    const id = await store({ mode: 'track', discipline: 'rally', track: sheets([photo('pm-0'), photo('pm-1')]), turning: sheets([photo('pm-1')]) });
    await sendFromMap(id, picks('track', 1));
    await mapHas(id, ['pm-0']);
    await openEditor();
    await removeFromSheet('pm-1');
    await wait(100);
    expect(hasFile(id, 'pm-1')).toBe(true);
  });
});

/**
 * Found when the branches were joined on 2026-12-29: files are now checked one by one
 * before they get on a sheet, which takes seconds, and what does not fit goes to
 * Candidates. Both meet the sync and the check before the PDF.
 */
describe('6. files the user adds, together with the sync and the PDF (2026-12-29)', () => {
  /** Drop files on the first empty place of the page, which is on set 1. */
  const dropOnSheet = (files: File[]) => {
    const place = screen.getAllByText(cs.upload.clickOrDrop)[0].closest('[role=presentation]')!;
    fireEvent.drop(place, {
      dataTransfer: {
        types: ['Files'], files, getData: () => '',
        items: files.map(file => ({ kind: 'file', type: file.type, getAsFile: () => file })),
      },
    });
  };
  /** A photo that takes its time to be read, as from a memory card. */
  const slowFile = (name: string) => {
    const gate = makeGate();
    const file = makeImageFile(name);
    const read = file.arrayBuffer.bind(file);
    file.arrayBuffer = async () => { await gate.opened; return read(); };
    return { file, gate };
  };
  const sent = (photoId: string, label?: string, flag: Pick['flag'] = 'pick-track'): Pick => ({ photoId, flag, ...(label ? { label } : {}) });
  const tiles = () => screen.getAllByTestId('canvas').map(c => c.textContent);

  it('a photo that gets on the sheet while the PDF is being prepared, and shifts a letter, stops it', async () => {
    const id = await store({ mode: 'track', discipline: 'rally', track: sheets([photo('pm-0:A')], [photo('own0')]) });
    await sendFromMap(id, [sent('pm-0', 'A')]);
    await openEditor();
    expect(tiles()).toEqual(['pm-0:A', 'own0:B']);
    const map = makeGate();
    storage.beforeRead = read => (read.kind === 'json' && read.name === MAP_PICKS_FILENAME ? map.opened : undefined);
    clickPdf();
    await wait(30);
    dropOnSheet([makeImageFile('nova.jpg')]);
    // The new photo took B, so the one on set 2 is C. The click was about B.
    await waitFor(() => expect(tiles()[2]).toBe('own0:C'));
    storage.beforeRead = null;
    map.open();
    await wait(300);
    expect(generatePDF).not.toHaveBeenCalled();
    expect(await screen.findByText(cs.pdf.error.sheetsChanged)).toBeInTheDocument();
    noNotice(); // Not the map's doing.
    clickPdf();
    await pdfMade();
    expect(printed()[1]).toEqual(['own0:C']);
  });

  it.each<Discipline>(['precision', 'rally'])('the PDF waits until dropped photos are on the sheet, else FP is on the wrong one (%s)', async (discipline) => {
    await store({ mode: 'turningpoint', discipline, turning: sheets([photo('own0'), photo('own1')]) });
    await openEditor();
    const { file, gate } = slowFile('cil.jpg');
    dropOnSheet([file]);
    await wait(50);
    clickPdf();
    await wait(300);
    expect(generatePDF).not.toHaveBeenCalled();
    expect(await screen.findByText(cs.pdf.waitsForPhotos)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: cs.actions.generatePdf })).toBeDisabled();
    gate.open();
    await waitFor(() => expect(tiles()).toHaveLength(3));
    await waitFor(() => expect(screen.queryByText(cs.pdf.waitsForPhotos)).toBeNull());
    clickPdf();
    await pdfMade();
    expect(printed()[0].map(p => p.split(':')[1])).toEqual(['SP', 'TP1', 'FP']);
  });

  it('what did not fit stays in Candidates, and a removed photo of the map does not take its place', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, picks('turningpoint', 7));
    await openEditor();
    await removeFromSheet('pm-3');
    dropOnSheet(Array.from({ length: 5 }, (_, i) => makeImageFile(`moje${i}.jpg`)));
    expect(await screen.findByTestId('photo-import-message')).toHaveTextContent('3 na archu, 2 v Kandidátech');
    await focusWindow();
    const names = async () => {
      const { sets, candidates } = await onDisk(id);
      return [sets.set1.photos, candidates!.photos].map(list => list.map(p => p.filename));
    };
    const expected = [
      ['pm-0.jpg', 'pm-1.jpg', 'pm-2.jpg', 'pm-4.jpg', 'pm-5.jpg', 'pm-6.jpg', 'moje0.jpg', 'moje1.jpg', 'moje2.jpg'],
      ['moje3.jpg', 'moje4.jpg'],
    ];
    expect(await names()).toEqual(expected);
    noNotice();
    clickPdf();
    await pdfMade();
    expect(printed()[0].at(-1)).toMatch(/:FP$/);
    expect(await names()).toEqual(expected);
  });

  it('a photo the map wants on the full set 2 keeps its place when the user fills that set', async () => {
    const id = await store({ mode: 'track', discipline: 'rally', track: sheets([photo('pm-0'), photo('pm-1')], Array.from({ length: 9 }, (_, i) => photo(`own${i}`))) });
    await sendFromMap(id, picks('track', 2, 'set1'));
    await openEditor();
    await sendFromMap(id, [picks('track', 1, 'set1')[0], { ...picks('track', 2)[1], set: 'set2' }]);
    await focusWindow();
    expect(screen.getByTestId('blocked-map-moves')).toHaveTextContent('pm-1.jpg');
    dropOnSheet(Array.from({ length: 8 }, (_, i) => makeImageFile(`moje${i}.jpg`)));
    expect(await screen.findByTestId('photo-import-message')).toHaveTextContent('7 na archu, 1 v Kandidátech');
    await focusWindow();
    expect((await onSheets(id))[0].slice(0, 2)).toEqual(['pm-0', 'pm-1']);
    expect((await onSheets(id)).map(set => set.length)).toEqual([9, 9]);
    noNotice();
  });

  it('comparison on the map: the letter goes from the rejected photo on the sheet to the winner', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, [sent('pm-0', 'A'), sent('pm-1', 'B')]);
    await openEditor();
    // pm-2, not chosen before, won over pm-0 and took its letter.
    await sendFromMap(id, [sent('pm-1', 'B'), sent('pm-2', 'A')]);
    clickPdf();
    expect(await notice()).toHaveTextContent('pm-2.jpg');
    expect(tiles()).toEqual(['pm-0:', 'pm-1:B', 'pm-2:A']);
    await confirmChanges();
    // The rejected one is still on the sheet; no letter is printed twice.
    clickPdf();
    expect(await screen.findByRole('dialog')).toHaveTextContent('pm-0.jpg');
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('comparison on the map won by a photo removed here: it stays removed, and the PDF asks', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, [sent('pm-0', 'A'), sent('pm-1')]);
    await openEditor();
    await removeFromSheet('pm-1');
    await sendFromMap(id, [sent('pm-1', 'A')]);
    clickPdf();
    expect(await screen.findByRole('dialog')).toHaveTextContent('pm-0.jpg');
    expect(generatePDF).not.toHaveBeenCalled();
    expect(screen.getByTestId('removed-map-photos')).toHaveTextContent('pm-1.jpg');
    fireEvent.click(screen.getByRole('button', { name: cs.labelCheck.back }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    // Returned, it has the letter it won, not the one from before.
    fireEvent.click(within(screen.getByTestId('removed-map-photos')).getByRole('button'));
    await trayButton('pm-1', cs.candidates.sendToSet1);
    expect(tiles()).toEqual(['pm-0:', 'pm-1:A']);
  });

  it('comparison on the map won by a turning point: the freed letter goes to a photo added here, and is announced', async () => {
    const id = await store({ mode: 'track', discipline: 'rally', track: sheets([photo('pm-0:A'), photo('pm-1:B'), photo('own0')]) });
    await sendFromMap(id, [sent('pm-0', 'A'), sent('pm-1', 'B')]);
    await openEditor();
    expect(tiles()).toEqual(['pm-0:A', 'pm-1:B', 'own0:C']);
    await sendFromMap(id, [sent('pm-1', 'B'), sent('pm-2', undefined, 'pick-turning')]);
    clickPdf();
    expect(await notice()).toHaveTextContent('own0.jpg: C → A');
    expect(tiles()).toEqual(['pm-0:', 'pm-1:B', 'own0:A']);
    expect(generatePDF).not.toHaveBeenCalled();
    expect(ids((await onDisk(id)).setsTurning!.set1.photos)).toEqual(['pm-2']);
  });
});

/** `count` picks from `from` on, for one sheet. Track photos have letters, as from the real map. */
const range = (mode: Mode, from: number, count: number, set?: SetKey): Pick[] =>
  Array.from({ length: count }, (_, i) => ({
    photoId: `pm-${from + i}`, flag: flagOf(mode), ...(set ? { set } : {}),
    ...(mode === 'track' ? { label: 'ABCDEFGHIJKLMNOPQRSTUVW'[from + i] } : { point: from + i }),
  }));
const idsOf = (sent: Pick[]) => sent.map(p => p.photoId);
const printedIds = () => printed().map(sheet => sheet.map(p => p.split(':')[0]));

describe('7. a photo picked on the map does not get lost in Candidates (2026-12-29)', () => {
  it.each<Mode>(['track', 'turningpoint'])('a changed split and one more photo in one sync: it gets the room the moves make (%s)', async (mode) => {
    const full = mode === 'track' ? 9 : 10;
    const id = await store({ mode, discipline: 'rally' });
    await sendFromMap(id, [...range(mode, 0, 5, 'set1'), ...range(mode, 5, full, 'set2')]);
    await openEditor();
    // The break moves by three, and there is one more photo at the end of the route.
    const last = `pm-${5 + full}`;
    await sendFromMap(id, [...range(mode, 0, 8, 'set1'), ...range(mode, 8, full - 2, 'set2')]);
    await focusWindow();
    expect(await inTray(id)).toEqual([]);
    expect(await notice()).toHaveTextContent(`${last}.jpg`);
    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printedIds()).toEqual([idsOf(range(mode, 0, 8)), idsOf(range(mode, 8, full - 2))]);
    expect(printed()[1].at(-1)).toBe(`${last}:${mode === 'track' ? 'O' : 'FP'}`);
    expect(screen.queryByRole('dialog')).toBeNull(); // Nothing is offered for deletion.
  });

  it.each<Mode>(['track', 'turningpoint'])('the same when the editor is opened after the change (%s)', async (mode) => {
    const full = mode === 'track' ? 9 : 10;
    const id = await store({ mode, discipline: 'rally' });
    await sendFromMap(id, [...range(mode, 0, 5, 'set1'), ...range(mode, 5, full, 'set2')]);
    const view = await openEditor();
    view.unmount();
    resetCompetitionServiceCaches(competitionService);
    await sendFromMap(id, [...range(mode, 0, 8, 'set1'), ...range(mode, 8, full - 2, 'set2')]);
    await openEditor();
    expect(await inTray(id)).toEqual([]);
    clickPdf();
    await pdfMade();
    expect(printedIds()).toEqual([idsOf(range(mode, 0, 8)), idsOf(range(mode, 8, full - 2))]);
  });

  it('a full sheet without a split, then 4 + 5 and one more for set 1', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, range('track', 0, 9));
    await openEditor();
    await sendFromMap(id, [...range('track', 0, 4, 'set1'), ...range('track', 4, 5, 'set2'), ...range('track', 9, 1, 'set1')]);
    await focusWindow();
    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printed()).toEqual([['pm-0:A', 'pm-1:B', 'pm-2:C', 'pm-3:D', 'pm-9:J'], ['pm-4:E', 'pm-5:F', 'pm-6:G', 'pm-7:H', 'pm-8:I']]);
  });

  it('on the sheets that are not on screen, whose moves wait until they are', async () => {
    const id = await store({ mode: 'track', discipline: 'rally', track: sheets([photo('own0')]) });
    await sendFromMap(id, [...range('turningpoint', 0, 5, 'set1'), ...range('turningpoint', 5, 10, 'set2')]);
    await openEditor();
    await sendFromMap(id, [...range('turningpoint', 0, 8, 'set1'), ...range('turningpoint', 8, 8, 'set2')]);
    await focusWindow();
    await focusWindow();
    expect(await inTray(id)).toEqual(['pm-15']);
    fireEvent.click(screen.getByRole('button', { name: cs.mode.turningpoint.name }));
    await confirmChanges();
    expect(await inTray(id)).toEqual([]);
    expect(await onSheets(id)).toEqual([idsOf(range('turningpoint', 0, 8)), idsOf(range('turningpoint', 8, 8))]);
  });

  it('the tenth of set 1 leaves Candidates when the map moves it to set 2', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, range('track', 0, 10, 'set1'));
    await openEditor();
    expect(await inTray(id)).toEqual(['pm-9']);
    await sendFromMap(id, [...range('track', 0, 9, 'set1'), ...range('track', 9, 1, 'set2')]);
    await focusWindow();
    expect((await onSheets(id))[1]).toEqual(['pm-9']);
    expect(await notice()).toHaveTextContent('pm-9.jpg');
  });

  it.each<Discipline>(['rally', 'precision'])('one that does not fit is announced, and the track PDF asks (%s)', async (discipline) => {
    const id = await store({ mode: 'track', discipline });
    // Labels of the other discipline, so that the PDF has a second question after this one.
    const other = range('track', 0, 10, 'set1').map((p, i) => (discipline === 'precision' ? p : { ...p, label: String(i + 1) }));
    await sendFromMap(id, other);
    await openEditor();
    expect(screen.getByTestId('waiting-track')).toHaveTextContent('pm-9.jpg');
    fireEvent.click(within(screen.getByTestId('waiting-track')).getByRole('button', { name: cs.common.close }));
    expect(screen.queryByTestId('waiting-track')).toBeNull();
    clickPdf();
    let dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent('pm-9.jpg');
    expect(dialog).not.toHaveTextContent('pm-8.jpg');
    expect(generatePDF).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: cs.trackWaiting.exportAnyway }));
    // The answer holds while the labels are asked about.
    dialog = await screen.findByRole('dialog', { name: cs.labelCheck.title });
    fireEvent.click(within(dialog).getByRole('button', { name: cs.labelCheck.exportAnyway }));
    await pdfMade();
    expect(printed()[0]).toHaveLength(9);
  });

  it('room the USER makes is his: the waiting photo does not jump in, and is still asked about', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, range('track', 0, 10, 'set1'));
    await openEditor();
    await removeFromSheet('pm-0');
    await focusWindow();
    expect(await inTray(id)).toEqual(['pm-9']);
    clickPdf();
    expect(await screen.findByRole('dialog')).toHaveTextContent('pm-9.jpg');
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('a photo the user put aside is neither placed by a changed split nor asked about', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, range('track', 0, 4, 'set1'));
    await openEditor();
    await dragToTray('pm-1', 'set1');
    expect(screen.queryByTestId('waiting-track')).toBeNull();
    await sendFromMap(id, [...range('track', 0, 1, 'set1'), ...range('track', 1, 3, 'set2')]);
    await focusWindow();
    expect(await inTray(id)).toEqual(['pm-1']);
    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printed()).toEqual([['pm-0:A'], ['pm-2:C', 'pm-3:D']]);
  });
});

describe('8. a removal is about one kind of sheet (2026-12-29)', () => {
  const letters: Record<Discipline, string[]> = { rally: ['A', 'B', 'C'], precision: ['1', '2', '3'] };
  const track = (discipline: Discipline): Pick[] => letters[discipline].map((label, i) => ({ photoId: `pm-t${i}`, flag: 'pick-track', label }));
  const turning: Pick[] = [0, 1, 2].map(i => ({ photoId: `pm-o${i}`, flag: 'pick-turning' }));
  /** On the map pm-t2 has become a turning point, by its name the last one of the route. */
  const changed = (discipline: Discipline): Pick[] => [...turning, ...track(discipline).slice(0, 2), { photoId: 'pm-t2', flag: 'pick-turning' }];
  const edits = makeCanvasState({ brightness: 25, scale: 1.7 });

  const open = async (discipline: Discipline) => {
    const placed = track(discipline).map(p => photo(p.photoId, p.photoId === 'pm-t2' ? { canvasState: edits } : {}));
    const id = await store({ mode: 'track', discipline, track: sheets(placed) });
    await sendFromMap(id, [...track(discipline), ...turning]);
    await openEditor();
    return id;
  };
  /** Ways to take the photo off the track sheet; each returns with it gone from there. */
  const ways: Record<string, (id: string, discipline: Discipline) => Promise<void>> = {
    'changed on the map, then removed after the question before the track PDF': async (id, discipline) => {
      await sendFromMap(id, changed(discipline));
      clickPdf();
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent('pm-t2.jpg');
      fireEvent.click(within(dialog).getByRole('button', { name: cs.labelCheck.back }));
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await removeFromSheet('pm-t2');
    },
    'removed, then changed on the map': async (id, discipline) => {
      await removeFromSheet('pm-t2');
      await focusWindow();
      await sendFromMap(id, changed(discipline));
    },
    'changed on the map, then put into Candidates and deleted there': async (id, discipline) => {
      await sendFromMap(id, changed(discipline));
      await focusWindow();
      await dragToTray('pm-t2', 'set1');
      await trayButton('pm-t2', cs.candidates.delete);
    },
  };

  it.each(Object.keys(ways).flatMap(way => (['rally', 'precision'] as const).map(discipline => [way, discipline] as const)))(
    '%s: it is a turning point in the PDF (%s)', async (way, discipline) => {
      const id = await open(discipline);
      await ways[way](id, discipline);
      fireEvent.click(screen.getByRole('button', { name: cs.mode.turningpoint.name }));
      expect(await notice()).toHaveTextContent('pm-t2.jpg');
      await confirmChanges();
      clickPdf();
      await pdfMade();
      expect(printed()[0]).toEqual(['pm-o0:SP', 'pm-o1:TP1', 'pm-o2:TP2', 'pm-t2:FP']);
      const [back] = (await onDisk(id)).sets.set1.photos.slice(-1);
      expect(back.canvasState).toEqual(edits);
      expect(back).not.toHaveProperty('keptOff');
      expect(screen.queryByTestId('removed-map-photos')).toBeNull();
    });

  it('removed from the turning points as well, it stays removed', async () => {
    const id = await open('rally');
    await ways['removed, then changed on the map'](id, 'rally');
    fireEvent.click(screen.getByRole('button', { name: cs.mode.turningpoint.name }));
    await notice();
    await removeFromSheet('pm-t2');
    await focusWindow();
    clickPdf();
    await pdfMade();
    expect(printed()[0]).toEqual(['pm-o0:SP', 'pm-o1:TP1', 'pm-o2:FP']);
    expect(screen.getByTestId('removed-map-photos')).toHaveTextContent('pm-t2.jpg');
  });

  it('the other way round: taken off the turning points, it is a track photo', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'rally' });
    await sendFromMap(id, [...track('rally').slice(0, 2), ...turning]);
    await openEditor();
    await sendFromMap(id, [...track('rally').slice(0, 2), { photoId: 'pm-o1', flag: 'pick-track', label: 'C' }, turning[0], turning[2]]);
    await focusWindow();
    await removeFromSheet('pm-o1');
    fireEvent.click(screen.getByRole('button', { name: cs.mode.track.name }));
    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printed()[0]).toEqual(['pm-t0:A', 'pm-t1:B', 'pm-o1:C']);
  });

  it.each<[string, Mode]>([['turning point', 'turningpoint'], ['track photo', 'track']])(
    'its picture cannot be read: the PDF asks about the missing %s', async (_what, mode) => {
      const sent = (flag: Pick['flag']): Pick[] => [{ photoId: 'pm-x', flag, ...(flag === 'pick-track' ? { label: 'B' } : {}) },
        mode === 'track' ? { photoId: 'pm-0', flag: 'pick-track', label: 'A' } : { photoId: 'pm-0', flag: 'pick-turning' }];
      const from: Mode = mode === 'track' ? 'turningpoint' : 'track';
      const id = await store({ mode: from, discipline: 'rally' });
      await sendFromMap(id, sent(flagOf(from)));
      await openEditor();
      await removeFromSheet('pm-x');
      const read = storage.getPhotoBlob.bind(storage);
      vi.spyOn(storage, 'getPhotoBlob').mockImplementation(async (dir, photoId) => {
        if (photoId === 'pm-x') throw new Error('locked');
        return read(dir, photoId);
      });
      await sendFromMap(id, sent(flagOf(mode)));
      fireEvent.click(screen.getByRole('button', { name: cs.mode[mode].name }));
      await wait(200);
      clickPdf();
      const dialog = await screen.findByRole('dialog');
      expect(dialog).toHaveTextContent(mode === 'track' ? 'pm-x.jpg' : 'Některé fotky jste odebrali z traťového listu');
      expect(generatePDF).not.toHaveBeenCalled();
    });

  it('a track photo still lying among the turning points: the track PDF asks', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, [...track('rally'), ...turning]);
    await openEditor();
    await sendFromMap(id, [...track('rally'), { photoId: 'pm-o1', flag: 'pick-track', label: 'D' }, turning[0], turning[2]]);
    clickPdf();
    expect(await screen.findByRole('dialog')).toHaveTextContent('pm-o1.jpg');
    expect(generatePDF).not.toHaveBeenCalled();
  });
});

describe('9. a photo put aside in Candidates stays there (2026-12-29)', () => {
  it.each<Mode>(['track', 'turningpoint'])('deleted on the map, kept on the sheet and put aside for a moment (%s)', async (mode) => {
    const kept = sheets([photo('pm-0'), photo('pm-1')]);
    const id = await store({ mode, discipline: 'rally', ...(mode === 'track' ? { track: kept } : { turning: kept }) });
    await sendFromMap(id, picks(mode, 1));
    await mapHas(id, ['pm-0']);
    await openEditor();
    await dragToTray('pm-1', 'set1');
    await focusWindow();
    await wait(100);
    expect(await inTray(id)).toEqual(['pm-1']);
    expect(hasFile(id, 'pm-1')).toBe(true);
    // The map does not send it, so nobody says that it is missing on the sheet.
    clickPdf();
    await pdfMade();
    fireEvent.click(await screen.findByRole('button', { name: cs.candidates.cleanup.keep }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await trayButton('pm-1', mode === 'track' ? cs.candidates.sendToSet1 : cs.candidates.sendToPage1);
    await focusWindow();
    expect((await onSheets(id))[0]).toEqual(['pm-0', 'pm-1']);
    // Deleted here as well, it is gone for good, and its file with it at the next start.
    await removeFromSheet('pm-1');
    await openAgain();
    await waitFor(() => expect(hasFile(id, 'pm-1')).toBe(false));
  });

  it('replaced on the sheet by another photo, which puts it aside too', async () => {
    const nine = Array.from({ length: 9 }, (_, i) => photo(`pm-${i}`));
    const id = await store({ mode: 'track', discipline: 'rally', track: sheets(nine), tray: [photo('own', { flag: 'pick' })] });
    await sendFromMap(id, picks('track', 8));
    await mapHas(id, picks('track', 8).map(p => p.photoId));
    await openEditor();
    await dropOnPhoto('own', 'pm-8');
    await focusWindow();
    await wait(100);
    expect(await inTray(id)).toEqual(['pm-8']);
    expect(hasFile(id, 'pm-8')).toBe(true);
  });
});

describe('10. the clean-up after a PDF leaves the photos of the other kind alone (2026-12-30)', () => {
  /** How many photos of a kind the map picks for one sheet, one more than fits there. */
  const tooMany = (kind: Mode, discipline: Discipline) => (kind === 'track' || discipline === 'precision' ? 10 : 11);
  const other = (mode: Mode): Mode => (mode === 'track' ? 'turningpoint' : 'track');
  /** `count` picks with the labels of the discipline, `pm-<letter of the kind><number>`. */
  const sent = (kind: Mode, count: number, discipline: Discipline): Pick[] => Array.from({ length: count }, (_, i) => ({
    photoId: `pm-${kind === 'track' ? 'a' : 'o'}${i}`, flag: flagOf(kind), set: 'set1',
    ...(kind === 'track' ? { label: discipline === 'rally' ? 'ABCDEFGHIJKL'[i] : String(i + 1) } : {}),
  }));
  const deleteLeftovers = async (count: number) => {
    fireEvent.click(await screen.findByRole('button', { name: new RegExp(`^Smazat ${count} fot`) }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  };

  /** Three photos of `first`, one too many of the other kind, and an own photo nobody needs. */
  const open = async (first: Mode, discipline: Discipline) => {
    const id = await store({ mode: first, discipline, tray: [photo('own', { flag: 'neutral' })] });
    const second = other(first);
    await sendFromMap(id, [...sent(first, 3, discipline), ...sent(second, tooMany(second, discipline), discipline)]);
    await openEditor();
    const waiting = sent(second, tooMany(second, discipline), discipline).at(-1)!.photoId;
    expect(await inTray(id)).toEqual(['own', waiting]);
    return { id, second, waiting };
  };

  it.each(everySheet)('%s printed first (%s): the photo waiting for the other sheet is asked about before its PDF', async (first, discipline) => {
    const { id, second, waiting } = await open(first, discipline);
    clickPdf();
    await pdfMade();
    await deleteLeftovers(1); // Only the own one is unused.
    expect(await inTray(id)).toEqual([waiting]);

    fireEvent.click(screen.getByRole('button', { name: cs.mode[second].name }));
    await wait(200);
    clickPdf();
    await screen.findByRole('dialog', { name: second === 'track' ? cs.trackWaiting.title : cs.turningWaiting.title });
    expect(generatePDF).toHaveBeenCalledTimes(1);
  });

  it('nor does it offer a photo put aside from the other sheet, which would be missing there', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, [...sent('track', 3, 'precision'), ...sent('turningpoint', 4, 'precision')]);
    await openEditor();
    await dragToTray('pm-o3', 'set1');
    fireEvent.click(screen.getByRole('button', { name: cs.mode.track.name }));
    await wait(200);
    clickPdf();
    await pdfMade();
    await waitFor(() => expect(screen.getByRole('button', { name: cs.actions.generatePdf })).toBeEnabled());
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await inTray(id)).toEqual(['pm-o3']);
  });

  it('a photo the map gives to the other kind while the question is open is not deleted', async () => {
    const id = await store({ mode: 'track', discipline: 'precision' });
    await sendFromMap(id, sent('track', 10, 'precision'));
    await openEditor();
    clickPdf();
    fireEvent.click(await screen.findByRole('button', { name: cs.trackWaiting.exportAnyway }));
    await screen.findByText(cs.candidates.cleanup.title);
    await sendFromMap(id, [...sent('track', 9, 'precision'), { photoId: 'pm-a9', flag: 'pick-turning' }]);
    await focusWindow();
    await deleteLeftovers(1);
    expect(await inTray(id)).toEqual(['pm-a9']);
    expect((await onDisk(id)).removedMapPhotos).toBeUndefined();
  });
});

describe('11. the buttons under a candidate push no photo off a full sheet (2026-12-30)', () => {
  it('track: the sheet stays, the user is told, and the PDF still asks', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, range('track', 0, 10, 'set1'));
    await openEditor();
    await trayButton('pm-9', cs.candidates.sendToSet1);
    expect((await onSheets(id))[0]).toEqual(idsOf(range('track', 0, 9)));
    expect(await inTray(id)).toEqual(['pm-9']);
    expect(await screen.findByTestId('sheet-full')).toHaveTextContent('Sada 1');
    expect(screen.getByTestId('waiting-track')).toHaveTextContent('pm-9.jpg');
    clickPdf();
    expect(await screen.findByRole('dialog')).toHaveTextContent('pm-9.jpg');
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('turning points, sent from the track sheets: the last one stays FP', async () => {
    const id = await store({ mode: 'track', discipline: 'precision' });
    await sendFromMap(id, picks('turningpoint', 10));
    await openEditor();
    await trayButton('pm-9', cs.candidates.sendToTP);
    expect(await screen.findByTestId('sheet-full')).toHaveTextContent(cs.candidates.otherKindFull.turningpoint);
    // The screen stays on the track sheets (2026-12-31), so look at the others on disk.
    expect(ids((await onDisk(id)).setsTurning!.set1.photos)).toEqual(idsOf(picks('turningpoint', 9)));
    expect(await inTray(id)).toEqual(['pm-9']);
  });

  it('two quick clicks for the last free place: the second photo waits, the first one keeps it', async () => {
    const own = (count: number, prefix: string) => Array.from({ length: count }, (_, i) => photo(`${prefix}${i}`, { flag: 'neutral' }));
    const id = await store({ mode: 'track', discipline: 'rally', track: sheets(own(8, 'placed')), tray: own(2, 'new') });
    await openEditor();
    const buttons = screen.getAllByRole('button', { name: cs.candidates.sendToSet1 });
    // In one go: the second click comes before the first one is on screen.
    await act(async () => { buttons.forEach(button => fireEvent.click(button)); });
    await wait(60);
    expect((await onSheets(id))[0]).toEqual([...ids(own(8, 'placed')), 'new0']);
    expect(await inTray(id)).toEqual(['new1']);
  });
});

describe('12. an open photo that the sync moves keeps the edits made after it (2026-12-30)', () => {
  /** Open the photo from the sheets, let the map change, then edit it. */
  const brighten = async () => {
    const slider = [...screen.getByRole('presentation').querySelectorAll<HTMLInputElement>('input[type="range"]')]
      .find(input => input.min === '-100' && input.max === '100')!;
    fireEvent.change(slider, { target: { value: '40' } });
    await wait(300); // The edit is stored after a short pause.
  };
  const stored = async (id: string, setKey: SetKey, photoId: string) =>
    (await onDisk(id)).sets[setKey].photos.find(p => p.id === photoId);

  it('moved to the other set by a changed split', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, range('track', 0, 4, 'set1'));
    await openEditor();
    fireEvent.click(screen.getByText('pm-2:C'));
    await screen.findByText('3 / 4');
    await sendFromMap(id, [...range('track', 0, 2, 'set1'), ...range('track', 2, 2, 'set2')]);
    await focusWindow();
    // The dialog follows as well: the arrows go through the set the photo is in now.
    expect(screen.getByText('1 / 2')).toBeInTheDocument();
    await brighten();
    expect((await stored(id, 'set2', 'pm-2'))?.canvasState.brightness).toBe(40);
  });

  it('put from Candidates on a sheet', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, range('track', 0, 10, 'set1'));
    await openEditor();
    fireEvent.click(await screen.findByTestId('candidate-thumb-pm-9'));
    await screen.findByRole('presentation');
    await sendFromMap(id, [...range('track', 0, 9, 'set1'), ...range('track', 9, 1, 'set2')]);
    await focusWindow();
    await brighten();
    expect((await stored(id, 'set2', 'pm-9'))?.canvasState.brightness).toBe(40);
  });

  it('closes when the photo is gone, instead of taking edits nobody stores', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, range('track', 0, 10, 'set1'));
    await openEditor();
    fireEvent.click(await screen.findByTestId('candidate-thumb-pm-9'));
    await screen.findByRole('presentation');
    expect(document.querySelector('.MuiModal-root')).not.toBeNull();
    await sendFromMap(id, range('track', 0, 9, 'set1'));
    await focusWindow();
    await waitFor(() => expect(document.querySelector('.MuiModal-root')).toBeNull());
  });
});

describe('13. turning points the map puts on a page go where their name says (2026-12-30)', () => {
  it('moved to page 2 by a changed split: the last point of the route is still FP', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'rally' });
    await sendFromMap(id, [...range('turningpoint', 0, 5, 'set1'), ...range('turningpoint', 5, 3, 'set2')]);
    await openEditor();
    await sendFromMap(id, [...range('turningpoint', 0, 3, 'set1'), ...range('turningpoint', 3, 5, 'set2')]);
    await focusWindow();
    expect(await notice()).toHaveTextContent(cs.mapChanges.hintTurning);
    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printed()).toEqual([
      ['pm-0:SP', 'pm-1:TP1', 'pm-2:TP2'],
      ['pm-3:TP3', 'pm-4:TP4', 'pm-5:TP5', 'pm-6:TP6', 'pm-7:FP'],
    ]);
  });

  it.each<Discipline>(['precision', 'rally'])('picked later in the middle of the route: it is not printed as FP (%s)', async (discipline) => {
    const id = await store({ mode: 'turningpoint', discipline });
    const all = range('turningpoint', 0, 4);
    await sendFromMap(id, all.filter(p => p.photoId !== 'pm-2'));
    await openEditor();
    await sendFromMap(id, all);
    await focusWindow();
    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printed()[0]).toEqual(['pm-0:SP', 'pm-1:TP1', 'pm-2:TP2', 'pm-3:FP']);
  });

  // The first version of this fix took the alphabet for the route: `fp` went in front of `sp`.
  const named = (...names: string[]): Pick[] => names.map(name => (
    { photoId: `pm-${name}`, flag: 'pick-turning', point: name === 'sp' ? 0 : name === 'fp' ? 8 : Number(name.slice(2)) }));

  it.each<Discipline>(['precision', 'rally'])('the finish picked last, in an editor opened anew: every label stays (%s)', async (discipline) => {
    const id = await store({ mode: 'turningpoint', discipline });
    await sendFromMap(id, named('sp', 'tp1', 'tp2'));
    const view = await openEditor();
    view.unmount();
    resetCompetitionServiceCaches(competitionService);
    // In the order of the alphabet, as the map used to write the file: it must not matter.
    await sendFromMap(id, named('fp', 'sp', 'tp1', 'tp2'));
    await openEditor();
    clickPdf(); // Nothing to ask about: the names say the order.
    await pdfMade();
    expect(printed()[0]).toEqual(['pm-sp:SP', 'pm-tp1:TP1', 'pm-tp2:TP2', 'pm-fp:FP']);
  });

  it.each<Discipline>(['precision', 'rally'])('a name that says nothing: the new photo is a guess, so the PDF waits, also in an editor opened anew (%s)', async (discipline) => {
    const id = await store({ mode: 'turningpoint', discipline });
    const camera = (...names: string[]): Pick[] => names.map(name => ({ photoId: `pm-${name}`, flag: 'pick-turning' }));
    await sendFromMap(id, camera('IMG_1', 'IMG_3'));
    const view = await openEditor();
    expect(screen.queryByTestId('map-changes')).toBeNull(); // The first photos: the user has just come to see them.
    view.unmount();
    resetCompetitionServiceCaches(competitionService);
    await sendFromMap(id, camera('IMG_1', 'IMG_2', 'IMG_3'));
    await openEditor();
    expect(await notice()).toHaveTextContent(cs.mapChanges.hintTurning);
    clickPdf();
    await wait(300);
    expect(generatePDF).not.toHaveBeenCalled();
    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printed()[0]).toEqual(['pm-IMG_1:SP', 'pm-IMG_3:TP1', 'pm-IMG_2:FP']);
  });
});

describe('14. a turning point printed as another point than its name says is asked about (2026-12-30)', () => {
  const NAMES = ['SP', 'TP 1', 'TP 2', 'TP 3', 'TP 4', 'TP 5', 'TP 6', 'TP 7', 'FP'];
  const ALL = ['sp', 'tp1', 'tp2', 'tp3', 'tp4', 'tp5', 'tp6', 'tp7', 'fp'];
  const without = (...names: string[]) => ALL.filter(name => !names.includes(name));
  // By a computed path: the type checker would otherwise check the map app from here.
  let buildMapPicks: (markers: object[], split: object) => (Pick & { filename: string })[];
  beforeAll(async () => {
    const writer = new URL('../../../map-corridors/src/handoff/mapPicksWriter.ts', import.meta.url).pathname;
    ({ buildMapPicks } = await import(/* @vite-ignore */ writer));
  });
  /** What the real map writes for these photos; `id=name` is a photo renamed there. */
  const fromMap = (photos: string[], discipline: Discipline, route = NAMES) => buildMapPicks(
    photos.map(photo => {
      const [id, displayName] = photo.split('=');
      return { id, photoId: `pm-${id}`, name: `${id}.JPG`, ...(displayName ? { displayName } : {}), lng: 14, lat: 50, flag: 'pick-turning' };
    }),
    {
      waypoints: route.map((name, i) => ({ name, coord: [14 + i / 10, 50] })),
      breakWaypointName: discipline === 'rally' ? 'TP 5' : null, trackMatchById: {},
    },
  );
  let view: ReturnType<typeof render>;
  const open = async () => { view = await openEditor(); };
  /** The user goes to the map; the next `open` is a new page that remembers only what was saved. */
  const leave = () => { view.unmount(); resetCompetitionServiceCaches(competitionService); };
  const question = () => screen.findByRole('dialog', { name: cs.labelCheck.title });
  /** The line of one photo in the question. */
  const line = (name: string, named: string, label: string) => new RegExp(`${name}.*patří k ${named}, vytiskne se ${label}$`);

  it.each<[string, Discipline, string[], string[], [string, string, string][]]>([
    ['a second photo of one point (rally)', 'rally', ALL, [...ALL, 'x=TP4 (2)'], [['TP4 \\(2\\)', 'TP4', 'TP5'], ['tp5.JPG', 'TP5', 'TP6']]],
    ['a second photo of one point (precision)', 'precision', without('tp7'), [...without('tp7'), 'x=TP2 kostel'], [['TP2 kostel', 'TP2', 'TP3'], ['tp6.JPG', 'TP6', 'TP7']]],
    ['a point without a photo', 'precision', ['sp', 'tp1', 'tp2', 'fp'], ['sp', 'tp1', 'tp2', 'tp4', 'fp'], [['tp4.JPG', 'TP4', 'TP3']]],
    ['no photo of the finish', 'precision', ['sp', 'tp1'], ['sp', 'tp1', 'tp2'], [['tp2.JPG', 'TP2', 'FP']]],
    ['names swapped on the map after the photos were placed', 'precision', ALL, [...without('tp4', 'tp5'), 'tp4=TP5', 'tp5=TP4'], [['TP5', 'TP5', 'TP4'], ['TP4', 'TP4', 'TP5']]],
  ])('%s', async (_name, discipline, first, then, wrong) => {
    const id = await store({ mode: 'turningpoint', discipline });
    await sendFromMap(id, fromMap(first, discipline));
    await open();
    leave();
    await sendFromMap(id, fromMap(then, discipline));
    await open();
    clickPdf();
    const dialog = await question();
    for (const [name, named, label] of wrong) expect(within(dialog).getByText(line(name, named, label))).toBeInTheDocument();
    expect(generatePDF).not.toHaveBeenCalled();
    // The user may know better.
    fireEvent.click(within(dialog).getByRole('button', { name: cs.labelCheck.exportAnyway }));
    await pdfMade();
  });

  it.each<Discipline>(['rally', 'precision'])('a guess that was not confirmed is not forgotten when the photo is renamed on the map (%s)', async (discipline) => {
    const id = await store({ mode: 'turningpoint', discipline });
    await sendFromMap(id, fromMap(without('tp3'), discipline));
    await open();
    leave();
    await sendFromMap(id, fromMap([...without('tp3'), 'IMG_9'], discipline));
    await open();
    expect(await notice()).toHaveTextContent(cs.mapChanges.hintTurning);
    leave();
    await sendFromMap(id, fromMap([...without('tp3'), 'IMG_9=TP3'], discipline));
    await open();
    clickPdf();
    expect(within(await question()).getByText(line('tp4.JPG', 'TP4', 'TP3'))).toBeInTheDocument();
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('nor when the page is only loaded again', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, fromMap(['sp', 'tp1', 'tp2', 'fp'], 'precision'));
    await open();
    leave();
    await sendFromMap(id, fromMap(['sp', 'tp1', 'tp2', 'fp', 'IMG_9'], 'precision'));
    await open();
    leave();
    await open();
    clickPdf();
    expect(within(await question()).getByText(line('fp', 'FP', 'TP3'))).toBeInTheDocument();
  });

  it('photos placed from a list of an old version, once the map has said their points', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    // It was in the order of the alphabet and said no point.
    await sendFromMap(id, fromMap(ALL, 'precision').map(({ point: _point, pointLabel: _label, ...pick }) => pick)
      .sort((a, b) => a.photoId.localeCompare(b.photoId)));
    await open();
    leave();
    await sendFromMap(id, fromMap(ALL, 'precision'));
    await open();
    clickPdf();
    expect(within(await question()).getByText(line('fp', 'FP', 'SP'))).toBeInTheDocument();
  });

  it('does not ask when every photo is at its point, a missing one held by a "no photo" cell', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'rally' });
    await sendFromMap(id, fromMap(ALL, 'rally'));
    await open();
    clickPdf();
    await pdfMade();
    expect(printed()).toEqual([
      ['pm-sp:SP', 'pm-tp1:TP1', 'pm-tp2:TP2', 'pm-tp3:TP3', 'pm-tp4:TP4'],
      ['pm-tp5:TP5', 'pm-tp6:TP6', 'pm-tp7:TP7', 'pm-fp:FP'],
    ]);
  });

  // The start was named START, so the map does not know it. Counting the points made cp1
  // belong to SP: the shifted sheet was printed without a word and a right one asked about.
  it('a route of CP points without its start: every shifted photo is listed', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, fromMap(['cp1', 'cp2', 'fp', 'sp'], 'precision', ['CP 1', 'CP 2', 'FP']));
    await open();
    clickPdf();
    const dialog = await question();
    for (const [name, named, label] of [['cp1.JPG', 'TP1', 'SP'], ['cp2.JPG', 'TP2', 'TP1'], ['fp.JPG', 'FP', 'TP2']]) {
      expect(within(dialog).getByText(line(name, named, label))).toBeInTheDocument();
    }
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('a nonsense point in the file costs the photo its place, not the photo', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    const picks = fromMap(['sp', 'tp1', 'fp'], 'precision');
    await sendFromMap(id, picks.map((pick, i) => (i === 1 ? { ...pick, point: -1.5 } : pick)));
    await open();
    expect((await onSheets(id))[0].slice().sort()).toEqual(['pm-fp', 'pm-sp', 'pm-tp1']);
  });
});

/**
 * Un-picked on the map and picked there again, a photo put aside here stayed in
 * Candidates: on no sheet, with no message and no question before the PDF, while the
 * answer sheet had it. The newer decision is the one on the map (2026-12-30).
 */
describe('15. a photo put aside comes back when it is picked on the map again (2026-12-30)', () => {
  const edits = makeCanvasState({ brightness: 25, scale: 1.7 });
  const without = (sent: Pick[], photoId: string) => sent.filter(p => p.photoId !== photoId);

  it.each(everySheet)('to the sheet, with its edits (%s, %s)', async (mode, discipline) => {
    const placed = sheets([photo('pm-0'), photo('pm-1', { canvasState: edits }), photo('pm-2')]);
    const id = await store({ mode, discipline, ...(mode === 'track' ? { track: placed } : { turning: placed }) });
    const all = picks(mode, 3);
    await sendFromMap(id, all);
    await openEditor();
    await dragToTray('pm-1', 'set1');
    await sendFromMap(id, without(all, 'pm-1'));
    await focusWindow();
    await focusWindow();
    expect(await inTray(id)).toEqual(['pm-1']); // Not picked: put aside, and not lost.
    expect(hasFile(id, 'pm-1')).toBe(true);

    await sendFromMap(id, all);
    await focusWindow();
    expect(await inTray(id)).toEqual([]);
    expect(await onSheets(id)).toEqual([['pm-0', 'pm-2', 'pm-1'], []]);
    const back = (await onDisk(id)).sets.set1.photos[2];
    expect(back.canvasState).toMatchObject(edits);
    expect(back).not.toHaveProperty('keptOff');
    expect(await notice()).toHaveTextContent('pm-1.jpg');
    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printed().flat().map(p => p.split(':')[0])).toEqual(['pm-0', 'pm-2', 'pm-1']);
  });

  it.each(everySheet)('its sheet is full by then: it is asked about before the PDF (%s, %s)', async (mode, discipline) => {
    const full = mode === 'turningpoint' && discipline === 'rally' ? 10 : 9;
    const id = await store({ mode, discipline });
    // The map of a precision competition may still have a split from when it was a rally.
    const all = range(mode, 0, full + 1, 'set1').map(({ point: _point, ...pick }) => pick);
    await sendFromMap(id, all.slice(0, full));
    await openEditor();
    await dragToTray('pm-1', 'set1');
    await sendFromMap(id, without(all, 'pm-1')); // The last one takes the free place.
    await focusWindow();
    await confirmChanges();
    await sendFromMap(id, all);
    await focusWindow();
    expect(await inTray(id)).toEqual(['pm-1']);
    expect((await onSheets(id)).map(set => set.length)).toEqual([full, 0]);
    clickPdf();
    const dialog = await screen.findByRole('dialog', { name: mode === 'track' ? cs.trackWaiting.title : cs.turningWaiting.title });
    if (mode === 'track') {
      expect(dialog).toHaveTextContent('pm-1.jpg');
      expect(screen.getByTestId('waiting-track')).toHaveTextContent('pm-1.jpg');
    }
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('picked again with another split: to the set the map wants now', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, range('track', 0, 3, 'set1'));
    await openEditor();
    await dragToTray('pm-2', 'set1');
    await sendFromMap(id, range('track', 0, 2, 'set1'));
    await focusWindow();
    await sendFromMap(id, [...range('track', 0, 2, 'set1'), ...range('track', 2, 1, 'set2')]);
    await focusWindow();
    expect(await onSheets(id)).toEqual([['pm-0', 'pm-1'], ['pm-2']]);
  });

  it('in precision never to the set 2 that is not printed', async () => {
    const id = await store({ mode: 'track', discipline: 'precision' });
    await sendFromMap(id, range('track', 0, 3, 'set2'));
    await openEditor();
    await dragToTray('pm-2', 'set1');
    await sendFromMap(id, range('track', 0, 2, 'set2'));
    await focusWindow();
    await sendFromMap(id, range('track', 0, 3, 'set2'));
    await focusWindow();
    expect(await onSheets(id)).toEqual([['pm-0', 'pm-1', 'pm-2'], []]);
  });

  it('a damaged row at first does not hide it for good', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, picks('track', 2));
    await openEditor();
    await dragToTray('pm-1', 'set1');
    await sendFromMap(id, picks('track', 1));
    await focusWindow();
    await sendFromMap(id, [...picks('track', 1), { photoId: 'pm-1', flag: 'nonsense' as 'pick-track' }]);
    await focusWindow();
    await sendFromMap(id, picks('track', 2));
    await focusWindow();
    expect(screen.getByTestId('waiting-track')).toHaveTextContent('pm-1.jpg');
  });

  it('while the other kind of sheets is on screen: it is reported once its own are', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, picks('track', 3));
    await openEditor();
    await dragToTray('pm-1', 'set1');
    fireEvent.click(screen.getByRole('button', { name: cs.mode.turningpoint.name }));
    await wait(200);
    await sendFromMap(id, without(picks('track', 3), 'pm-1'));
    await focusWindow();
    await sendFromMap(id, picks('track', 3));
    await focusWindow();
    fireEvent.click(screen.getByRole('button', { name: cs.mode.track.name }));
    expect(await screen.findByTestId('waiting-track')).toHaveTextContent('pm-1.jpg');
  });

  it.each(everySheet)('one that stays picked all the time stays aside, unasked (%s, %s)', async (mode, discipline) => {
    const id = await store({ mode, discipline });
    await sendFromMap(id, picks(mode, 4));
    await openEditor();
    await dragToTray('pm-1', 'set1');
    await focusWindow();
    // Another photo is un-picked and picked again; that says nothing about this one.
    await sendFromMap(id, without(picks(mode, 4), 'pm-3'));
    await focusWindow();
    await sendFromMap(id, picks(mode, 4));
    await focusWindow();
    expect(await inTray(id)).toEqual(['pm-1']);
    expect(await onSheets(id)).toEqual([['pm-0', 'pm-2', 'pm-3'], []]);
    expect((await onDisk(id)).candidates!.photos[0].keptOff).toBe(mode);
    if (mode === 'track') {
      expect(screen.queryByTestId('waiting-track')).toBeNull();
      clickPdf();
      await pdfMade();
      expect(printed()[0].map(p => p.split(':')[0])).toEqual(['pm-0', 'pm-2', 'pm-3']);
    }
  });
});

/**
 * A photo picked on the map whose picture could not be read was only a line in the
 * console: it was nowhere in the editor, the PDF was made without it, and with turning
 * points the one before it could be printed as FP (2026-12-30).
 */
describe('16. a photo of the map whose picture cannot be read is asked about (2026-12-30)', () => {
  /** Let reading the pictures of these photos fail as given, until `mockRestore`. */
  const failToRead = (error: () => Error, ...photoIds: string[]) => {
    const read = storage.getPhotoBlob.bind(storage);
    return vi.spyOn(storage, 'getPhotoBlob').mockImplementation(async (dir, photoId) => {
      if (photoIds.includes(photoId)) throw error();
      return read(dir, photoId);
    });
  };
  const locked = () => new Error('locked');
  const missing = () => Object.assign(new Error('gone'), { name: 'NotFoundError' });
  const texts = (mode: Mode) => (mode === 'track' ? cs.trackWaiting : cs.turningWaiting);

  it.each(everySheet.flatMap(sheet => [[...sheet, 'locked', locked], [...sheet, 'missing', missing]] as const))(
    'the PDF names it, and can be made all the same (%s, %s, %s)', async (mode, discipline, _what, error) => {
      vi.spyOn(console, 'warn').mockImplementation(() => {});
      const id = await store({ mode, discipline });
      await sendFromMap(id, picks(mode, 3).map(p => (p.photoId === 'pm-2' ? { ...p, filename: 'Kostel.JPG' } : p)));
      failToRead(error, 'pm-2');
      await openEditor();
      expect(await onSheets(id)).toEqual([['pm-0', 'pm-1'], []]);
      clickPdf();
      const dialog = await screen.findByRole('dialog', { name: texts(mode).title });
      expect(dialog).toHaveTextContent(texts(mode).unreadable);
      expect(dialog).toHaveTextContent('Kostel.JPG');
      expect(dialog).not.toHaveTextContent('pm-1.jpg');
      expect(generatePDF).not.toHaveBeenCalled();
      fireEvent.click(within(dialog).getByRole('button', { name: texts(mode).exportAnyway }));
      await pdfMade();
      expect(printed()[0].map(p => p.split(':')[0])).toEqual(['pm-0', 'pm-1']);
    });

  it.each<Mode>(['track', 'turningpoint'])('an error that passes heals at the next sync, and nothing is asked (%s)', async (mode) => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const id = await store({ mode, discipline: 'rally' });
    await sendFromMap(id, picks(mode, 3));
    const failing = failToRead(locked, 'pm-2');
    await openEditor();
    clickPdf();
    const dialog = await screen.findByRole('dialog', { name: texts(mode).title });
    failing.mockRestore();
    await focusWindow();
    await waitFor(() => expect(dialog).not.toBeInTheDocument()); // No longer true, so it closes by itself.
    expect(await onSheets(id)).toEqual([['pm-0', 'pm-1', 'pm-2'], []]);
    await confirmChanges();
    clickPdf();
    await pdfMade();
    expect(printed()[0]).toHaveLength(3);
  });

  it('one of the other kind of sheets is not asked about here', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const id = await store({ mode: 'track', discipline: 'rally' });
    await sendFromMap(id, [...picks('track', 2), { photoId: 'pm-tp', flag: 'pick-turning' }]);
    failToRead(missing, 'pm-tp');
    await openEditor();
    clickPdf();
    await pdfMade();
  });
});
