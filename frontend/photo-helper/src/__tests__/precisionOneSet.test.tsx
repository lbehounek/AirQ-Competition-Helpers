/**
 * Precision flying has ONE set of photos, with at most nine turning points.
 * Regressions of 2026-12-29:
 *
 *  - LPH-14  "Send to set 2" existed in turning-point mode, and photos sent there
 *            disappeared from the screen and from the printed answer sheet
 *  - LPH-25  the screen offered nine turning points, the rest accepted ten; and the
 *            tenth photo sent by the map then waited in the tray without a word,
 *            while the ninth was printed as FP (rally sheets that overflow too)
 *
 * The real hook, the real service and the real app run on a storage double.
 */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, configure, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { DirectoryHandle } from '@airq/shared-storage';
import { MAP_PICKS_FILENAME } from '@airq/shared-handoff';
import AppApi from '../AppApi';
import { AspectRatioProvider } from '../contexts/AspectRatioContext';
import { I18nProvider } from '../contexts/I18nContext';
import { LabelingProvider } from '../contexts/LabelingContext';
import { LayoutModeProvider } from '../contexts/LayoutModeContext';
import { useCompetitionSystem } from '../hooks/useCompetitionSystem';
import cs from '../locales/cs.json';
import en from '../locales/en.json';
import { markTourSeen } from '../onboarding/photoHelperTour';
import { competitionService } from '../services/competitionService';
import { DRAG_PAYLOAD_MIME, serializeDragPayload } from '../utils/dragPayload';
import { setBootDiscipline } from '../utils/parseDiscipline';
import { resolveBootDiscipline } from '../utils/resolveBootDiscipline';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import type { CompetitionsIndex } from '../types/competition';
import { importResult, makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';
import { OpfsLikeStorage, installBlobUrls, makeImageFile, makeImageFiles, openAllGates } from './support/opfsLikeStorage';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
const { generatePDF } = vi.hoisted(() => ({ generatePDF: vi.fn(async (...args: unknown[]) => { void args; }) }));
vi.mock('../utils/pdfGenerator', () => ({ generatePDF }));
// jsdom cannot decode or draw images; the canvas has its own tests. The id shows which cell it is.
vi.mock('../components/PhotoEditorApi', () => ({ PhotoEditorApi: ({ photo }: { photo: ApiPhoto }) => <i data-testid="canvas">{photo.id}</i> }));

// Mounting the whole app takes seconds on a busy machine.
vi.setConfig({ testTimeout: 120_000 });
configure({ asyncUtilTimeout: 15_000 });

const ROOT = { path: '/' } as DirectoryHandle;
const INDEX_FILE = 'competitions-index.json';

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
type Sheets = ApiPhotoSession['sets'];

/** Photos with real bytes, named `<prefix>0`, `<prefix>1`, … */
const photos = (prefix: string, count: number, extra: Partial<ApiPhoto> = {}): ApiPhoto[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i}`, sessionId: 's', url: URL.createObjectURL(makeImageFile(`${prefix}${i}.jpg`)),
    label: '', filename: `${prefix}${i}.jpg`, canvasState: makeCanvasState(), ...extra,
  }));
const sheets = (set1: ApiPhoto[], set2: ApiPhoto[] = []): Sheets =>
  ({ set1: { title: 'První', photos: set1 }, set2: { title: 'Druhá', photos: set2 } });

/** Store a competition; `discipline` is what the start page recorded for it, if anything. */
async function store(
  options: { mode: Mode; track?: Sheets; turning?: Sheets; tray?: ApiPhoto[]; discipline?: 'rally' | 'precision' },
): Promise<string> {
  const track = options.track ?? sheets([]);
  const turning = options.turning ?? sheets([]);
  const { id } = await competitionService.createCompetition('Závod', {
    id: 's', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    mode: options.mode, competition_name: 'Závod', layoutMode: 'landscape',
    sets: options.mode === 'track' ? track : turning, setsTrack: track, setsTurning: turning,
    candidates: { photos: options.tray ?? [] },
  });
  await recordDiscipline(id, options.discipline);
  return id;
}

/** What the start page does when the user picks a discipline. */
async function recordDiscipline(id: string, discipline: 'rally' | 'precision' | undefined): Promise<void> {
  const index = (await storage.readJSON<CompetitionsIndex>(ROOT, INDEX_FILE))!;
  await storage.writeJSON(ROOT, INDEX_FILE, {
    ...index, competitions: index.competitions.map(c => (c.id === id ? { ...c, discipline } : c)),
  });
}

/** Address the page as the start page and the map do. */
const address = (discipline: 'rally' | 'precision' | null, competitionId?: string) => {
  const params = new URLSearchParams({ ...(discipline ? { discipline } : {}), ...(competitionId ? { competitionId } : {}) });
  window.history.replaceState(null, '', `/?${params}`);
};

/** What Photo Placement leaves for the editor: the files and the list of picks. */
async function sendFromMap(
  id: string, picks: Array<{ photoId: string; flag?: 'pick-track' | 'pick-turning'; set?: 'set1' | 'set2'; label?: string }>,
): Promise<void> {
  const compDir = { path: `/competitions/${id}` } as DirectoryHandle;
  const photosDir = await storage.getDirectoryHandle(compDir, 'photos', { create: true });
  for (const { photoId } of picks) await storage.savePhotoFile(photosDir, photoId, makeImageFile(`${photoId}.jpg`));
  await storage.writeJSON(compDir, MAP_PICKS_FILENAME, {
    version: 1, updatedAt: '2026-12-29T00:00:00.000Z',
    picks: picks.map(p => ({ flag: 'pick-turning', filename: `${p.photoId}.jpg`, ...p })),
  });
}
/** `count` turning points picked on the map, `pm-0`, `pm-1`, … in route order. */
const turningPicks = (count: number, set?: 'set1' | 'set2') =>
  Array.from({ length: count }, (_, i) => ({ photoId: `pm-${i}`, ...(set ? { set } : {}) }));
/** The user comes back from the map: the editor reads the picks again. */
const returnFromMap = () => act(async () => { document.dispatchEvent(new Event('visibilitychange')); });

const onDisk = async (id: string): Promise<ApiPhotoSession> =>
  (await storage.readJSON<ApiPhotoSession>({ path: `/competitions/${id}` } as DirectoryHandle, 'session.json'))!;
const ids = (list: ApiPhoto[] | undefined): string[] => (list ?? []).map(p => p.id);

/** The session hook on the competition in the address, once it is open. */
async function openHook() {
  const { result, unmount } = renderHook(() => useCompetitionSystem(), { wrapper: I18nProvider });
  await waitFor(() => expect(result.current.session).not.toBeNull());
  await waitFor(() => expect(result.current.loading).toBe(false));
  return { result, unmount };
}

const Providers = ({ children }: { children: ReactNode }) => (
  <I18nProvider>
    <AspectRatioProvider>
      <LabelingProvider>
        <LayoutModeProvider>{children}</LayoutModeProvider>
      </LabelingProvider>
    </AspectRatioProvider>
  </I18nProvider>
);
/** The whole editor, once a competition is open. */
async function openEditor() {
  render(<Providers><AppApi /></Providers>);
  await screen.findByTestId('tools-row');
}

/** Names of the buttons to the two sheets, called as the sheets on screen are. */
const sendTo = (mode: Mode) => (mode === 'track'
  ? [cs.candidates.sendToSet1, cs.candidates.sendToSet2]
  : [cs.candidates.sendToPage1, cs.candidates.sendToPage2]);

describe.each<Mode>(['track', 'turningpoint'])('LPH-14 (2026-12-29): no way into set 2 of precision, %s', (mode) => {
  it('the tray does not offer it', async () => {
    address('precision', await store({ mode, tray: photos('t', 1), discipline: 'precision' }));
    await openEditor();
    await screen.findByTestId('candidate-thumb-t0');
    expect(screen.queryAllByLabelText(sendTo(mode)[0]).length).toBeGreaterThan(0);
    expect(screen.queryAllByLabelText(sendTo(mode)[1])).toHaveLength(0);
  });

  it('rally still offers it', async () => {
    address('rally', await store({ mode, tray: photos('t', 1), discipline: 'rally' }));
    await openEditor();
    await screen.findByTestId('candidate-thumb-t0');
    expect(screen.queryAllByLabelText(sendTo(mode)[1]).length).toBeGreaterThan(0);
  });

  it('the session refuses it and every photo stays visible', async () => {
    const id = await store({ mode, tray: photos('t', 1), discipline: 'precision' });
    address('precision', id);
    const { result } = await openHook();

    await act(async () => { await result.current.promoteCandidateToSlot('t0', 'set2', 0); });
    expect(ids(result.current.session!.candidates?.photos)).toEqual(['t0']);

    let added: unknown;
    await act(async () => { added = await result.current.addPhotosToSet(makeImageFiles('new', 2), 'set2'); });
    expect(added).toEqual(importResult({ inTray: 2 }));
    await act(async () => { await result.current.addPlaceholderToSet('set2', 0); });

    expect(result.current.session!.sets.set2.photos).toEqual([]);
    expect(result.current.session!.candidates!.photos).toHaveLength(3);
    expect((await onDisk(id)).candidates!.photos).toHaveLength(3);
    expect(result.current.getSessionStats().set2Available).toBe(0);
  });
});

describe('LPH-25 (2026-12-29): a precision sheet takes nine turning points', () => {
  /** Precision turning points with `count` photos already on the sheet. */
  const openWith = async (count: number, tray: ApiPhoto[] = []) => {
    address('precision', await store({
      mode: 'turningpoint', turning: sheets(photos('p', count)), tray, discipline: 'precision',
    }));
    return (await openHook()).result;
  };

  it.each(['landscape', 'portrait'] as const)('dropped files past nine wait in the tray (%s)', async (layout) => {
    const result = await openWith(8);
    await act(async () => { await result.current.updateLayoutMode(layout); });
    await act(async () => { await result.current.addPhotosToTurningPoint(makeImageFiles('a', 2)); });
    expect(result.current.session!.sets.set1.photos).toHaveLength(9);
    expect(result.current.session!.candidates!.photos.map(p => p.filename)).toEqual(['a1.jpg']);

    await act(async () => { await result.current.addPhotosToSet(makeImageFiles('b', 1), 'set1'); });
    expect(result.current.session!.sets.set1.photos).toHaveLength(9);
    expect(result.current.session!.candidates!.photos).toHaveLength(2);
    expect(result.current.getSessionStats()).toMatchObject({ set1Available: 0, set2Available: 0, isComplete: true });
  });

  it('the tenth photo from the map, the tray or a "no photo" cell does not get on the sheet', async () => {
    const result = await openWith(9, photos('t', 1));
    const [pick] = photos('pm-', 1);
    await act(async () => { await result.current.importPickToSets(pick, 'turningpoint', 'set2'); });
    expect(ids(result.current.session!.candidates!.photos)).toEqual(['t0', 'pm-0']);

    await act(async () => { await result.current.addPlaceholderToSet('set1', 9); });
    expect(result.current.session!.sets.set1.photos).toHaveLength(9);

    // On a full sheet the last photo changes places with the one from the tray.
    await act(async () => { await result.current.promoteCandidateToSlot('t0', 'set1', 9); });
    expect(ids(result.current.session!.sets.set1.photos)).toEqual(['p0', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 't0']);
    expect(ids(result.current.session!.candidates!.photos)).toEqual(['pm-0', 'p8']);
    expect(result.current.session!.sets.set2.photos).toEqual([]);
  });

  it('a sheet saved with ten opens, is reported, and prints only after one is taken off', async () => {
    const id = await store({ mode: 'turningpoint', turning: sheets(photos('p', 10)), discipline: 'precision' });
    address('precision', id);
    await openEditor();

    const warning = cs.sets.overfilled
      .replace('{{setName}}', cs.turningpoint.page1).replace('{{count}}', '10')
      .replaceAll('{{limit}}', '9').replace('{{hidden}}', '1');
    expect(await screen.findByText(warning)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: cs.actions.generatePdf }));
    expect(await screen.findByText(cs.pdf.error.overfilled)).toBeInTheDocument();
    expect(generatePDF).not.toHaveBeenCalled();
    // Reported, not removed.
    expect((await onDisk(id)).sets.set1.photos).toHaveLength(10);
  });
});

describe('LPH-25 (2026-12-29): turning points from the map that do not fit are announced', () => {
  const waitingText = (count: number, limit: number, texts: typeof cs = cs) =>
    texts.turningWaiting.message.replace('{{count}}', String(count)).replace('{{limit}}', String(limit));
  const exportPdf = () => fireEvent.click(screen.getByRole('button', { name: cs.actions.generatePdf }));
  /** `id:label` of the photos handed to the PDF, per sheet. */
  const printed = () => generatePDF.mock.calls[0].slice(0, 2).map(
    set => (set as Sheets['set1']).photos.map(p => `${p.id}:${p.label}`));
  /** Once every pick of the map is on a sheet or in the tray. */
  const received = (id: string, count: number) => waitFor(async () => {
    const { sets, setsTurning, mode, candidates } = await onDisk(id);
    const turning = mode === 'turningpoint' ? sets : setsTurning!;
    expect([...turning.set1.photos, ...turning.set2.photos, ...candidates!.photos]).toHaveLength(count);
  });

  it('ten on a precision sheet: says so, and asks before the last one is printed as FP', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, turningPicks(10));
    address('precision', id);
    await openEditor();
    expect(await screen.findByText(waitingText(1, 9))).toBeInTheDocument();
    await received(id, 10);

    exportPdf();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(cs.turningWaiting.title);
    expect(generatePDF).not.toHaveBeenCalled();
    // Enter must not print a wrong sheet.
    expect(screen.getByRole('button', { name: cs.turningWaiting.back })).toHaveFocus();
    fireEvent.click(screen.getByRole('button', { name: cs.turningWaiting.back }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(generatePDF).not.toHaveBeenCalled();

    exportPdf();
    fireEvent.click(await screen.findByRole('button', { name: cs.turningWaiting.exportAnyway }));
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    expect(printed()[0].slice(-2)).toEqual(['pm-7:TP7', 'pm-8:FP']);
  });

  it('nine on a precision sheet: no message, no question', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, turningPicks(9));
    address('precision', id);
    await openEditor();
    await received(id, 9);
    expect(screen.queryByText(/FP/, { selector: '.MuiAlert-message' })).toBeNull();
    exportPdf();
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    expect(screen.queryByText(cs.turningWaiting.title)).toBeNull();
  });

  it.each([['cz', cs], ['en', en]] as const)('is there in track mode too, and stays until dismissed (%s)', async (locale, texts) => {
    window.localStorage.setItem('app-locale', locale);
    const id = await store({ mode: 'track', track: sheets(photos('a', 1)), discipline: 'precision' });
    await sendFromMap(id, turningPicks(11));
    address('precision', id);
    await openEditor();
    const message = waitingText(2, 9, texts);
    expect(await screen.findByText(message)).toBeInTheDocument();
    // The track sheet misses nothing, so its PDF is not held back.
    fireEvent.click(screen.getByRole('button', { name: texts.actions.generatePdf }));
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    // Nor does the clean-up after it offer to delete them: their own PDF is still to come.
    await waitFor(() => expect(screen.getByRole('button', { name: texts.actions.generatePdf })).toBeEnabled());
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(within(screen.getByText(message).closest<HTMLElement>('.MuiAlert-root')!).getByRole('button'));
    expect(screen.queryByText(message)).toBeNull();

    // Read again without a change: still dismissed. One more photo: shown again.
    await returnFromMap();
    expect(screen.queryByText(message)).toBeNull();
    await sendFromMap(id, turningPicks(12));
    await returnFromMap();
    expect(await screen.findByText(waitingText(3, 9, texts))).toBeInTheDocument();
  });

  it('goes away when the map takes the extra photo back', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, turningPicks(10));
    address('precision', id);
    await openEditor();
    await screen.findByText(waitingText(1, 9));
    await received(id, 10);
    exportPdf();
    await screen.findByRole('dialog');
    await sendFromMap(id, turningPicks(9));
    await returnFromMap();
    // The question closes as well: it would describe what is no longer true.
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(screen.queryByText(waitingText(1, 9))).toBeNull();
    exportPdf();
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
  });

  it('a freed place does not make the question go away while the photo still waits', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision', turning: sheets(photos('pm-', 8)), tray: photos('pm-9', 1, { flag: 'pick-turning' }) });
    address('precision', id);
    await openEditor();
    await screen.findByTestId('candidate-thumb-pm-90');
    expect(screen.queryByText(waitingText(1, 9))).toBeNull(); // It fits now.
    exportPdf();
    expect(await screen.findByRole('dialog')).toHaveTextContent(cs.turningWaiting.title);
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('counts a map photo that changed places with one from the tray', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision', turning: sheets(photos('pm-', 9)), tray: photos('t', 1) });
    address('precision', id);
    await openEditor();
    await screen.findByTestId('candidate-thumb-t0');
    exportPdf(); // An ordinary photo in the tray is no reason to ask.
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole('button', { name: cs.candidates.cleanup.keep }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    const cell = screen.getAllByTestId('canvas').find(el => el.textContent === 'pm-8')!;
    const payload = serializeDragPayload({ kind: 'tray', photoId: 't0' });
    fireEvent.drop(cell, { dataTransfer: { types: [DRAG_PAYLOAD_MIME], getData: (type: string) => (type === DRAG_PAYLOAD_MIME ? payload : ''), files: [], items: [] } });
    expect(await screen.findByText(waitingText(1, 9))).toBeInTheDocument();
    expect(await screen.findByTestId('candidate-thumb-pm-8')).toBeInTheDocument();
  });

  it.each([
    ['both pages full', turningPicks(21), 21],
    ['page 1 full, the split forbids page 2', [...turningPicks(11, 'set1'), { photoId: 'pm-z', set: 'set2' as const }], 12],
  ])('rally, %s: the same message and question', async (_name, picks, count) => {
    const id = await store({ mode: 'turningpoint', discipline: 'rally' });
    await sendFromMap(id, picks);
    address('rally', id);
    await openEditor();
    expect(await screen.findByText(waitingText(1, 10))).toBeInTheDocument();
    await received(id, count);
    exportPdf();
    expect(await screen.findByRole('dialog')).toHaveTextContent(cs.turningWaiting.title);
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('rally, twenty photos fit: no question', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'rally' });
    await sendFromMap(id, turningPicks(20));
    address('rally', id);
    await openEditor();
    await received(id, 20);
    exportPdf();
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    expect(printed()[1].at(-1)).toBe('pm-19:FP');
  });
});

/**
 * The labels fix reads the map again right before the PDF, this one limits the sheet
 * and asks about what is left over. Together: the answer has to come from the session
 * AFTER that reading. None of these tests tells the page that the map has changed.
 */
describe('the map changed in the window next to the editor, then the PDF (2026-12-29)', () => {
  const exportPdf = () => fireEvent.click(screen.getByRole('button', { name: cs.actions.generatePdf }));
  const exportAnyway = async () =>
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: cs.turningWaiting.exportAnyway }));
  /** `id:label` of both sheets of the last PDF. */
  const printed = () => generatePDF.mock.calls.at(-1)!.slice(0, 2).flatMap(
    set => (set as Sheets['set1']).photos.map(p => `${p.id}:${p.label}`));
  const onSheets = (id: string, expected: string[]) => waitFor(async () => {
    const { sets } = await onDisk(id);
    expect([...ids(sets.set1.photos), ...ids(sets.set2.photos)]).toEqual(expected);
  });
  /** The message about changes from the map holds the PDF; confirm it as a person does. */
  const confirmChanges = async () => {
    await screen.findByTestId('map-changes');
    // Looked up each time: another change brings another button.
    const button = () => screen.getByTestId('map-changes-confirm');
    expect(generatePDF).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).toBeNull();
    await waitFor(() => expect(button()).toBeEnabled(), { timeout: 5_000 });
    fireEvent.pointerDown(button());
    fireEvent.click(button());
    await waitFor(() => expect(screen.queryByTestId('map-changes')).toBeNull());
  };
  const text = (key: 'inCandidates' | 'onTrackSheets', count: number) => cs.turningWaiting[key].replace('{{count}}', String(count));

  it('a turning point that has just come does not take over FP unseen', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, turningPicks(3));
    address('precision', id);
    await openEditor();
    await onSheets(id, ['pm-0', 'pm-1', 'pm-2']);

    await sendFromMap(id, turningPicks(4));
    exportPdf();
    await confirmChanges();
    exportPdf();
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    expect(printed()).toEqual(['pm-0:SP', 'pm-1:TP1', 'pm-2:TP2', 'pm-3:FP']);
  });

  it('nor does a photo that the split of the map has just moved to the other page', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'rally' });
    const picks = (last: 'set1' | 'set2') => [...turningPicks(2, 'set1'), { photoId: 'pm-x', set: last, point: 2 }, { photoId: 'pm-y', set: 'set2' as const, point: 3 }];
    await sendFromMap(id, picks('set1'));
    address('rally', id);
    await openEditor();
    await onSheets(id, ['pm-0', 'pm-1', 'pm-x', 'pm-y']);

    await sendFromMap(id, picks('set2'));
    exportPdf();
    await confirmChanges();
    exportPdf();
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    expect(printed().slice(-2)).toEqual(['pm-x:TP2', 'pm-y:FP']); // As their names say.
  });

  it('track photos: an added one holds the PDF back, a changed letter of the map does not', async () => {
    const id = await store({ mode: 'track', discipline: 'rally' });
    const track = (...labels: string[]) => labels.map((label, i) => ({ photoId: `pm-${i}`, flag: 'pick-track' as const, label }));
    await sendFromMap(id, track('', ''));
    address('rally', id);
    await openEditor();
    await onSheets(id, ['pm-0', 'pm-1']);
    await sendFromMap(id, track('', '', ''));
    exportPdf();
    await confirmChanges();

    // A letter of the map belongs to its photo, wherever that lies.
    await sendFromMap(id, track('C', 'B', 'A'));
    exportPdf();
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    expect(printed()).toEqual(['pm-0:C', 'pm-1:B', 'pm-2:A']);
  });

  it('a photo that has just not fitted is asked about, and agreeing to it does not cover the next one', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, turningPicks(9));
    address('precision', id);
    await openEditor();
    await onSheets(id, ids(photos('pm-', 9)));

    await sendFromMap(id, turningPicks(10));
    exportPdf();
    expect(await screen.findByRole('dialog')).toHaveTextContent(text('inCandidates', 1));
    await sendFromMap(id, turningPicks(11));
    await exportAnyway();
    await waitFor(() => expect(screen.getByRole('dialog')).toHaveTextContent(text('inCandidates', 2)));
    expect(generatePDF).not.toHaveBeenCalled();
    await exportAnyway();
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    expect(printed().at(-1)).toBe('pm-8:FP');
  });

  it('an unreadable map does not block the turning points, but says that one may be missing', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision' });
    await sendFromMap(id, turningPicks(3));
    address('precision', id);
    await openEditor();
    await onSheets(id, ['pm-0', 'pm-1', 'pm-2']);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    storage.beforeRead = (read) => { if (read.kind === 'json' && read.name === MAP_PICKS_FILENAME) throw new Error('disk error'); };
    exportPdf();
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    expect(await screen.findByText(cs.pdf.mapNotReadTurning)).toBeInTheDocument();
  });

  it.each(['precision', 'rally'] as const)('a track photo that became a turning point on the map is missed on its sheet (%s)', async (discipline) => {
    const id = await store({ mode: 'turningpoint', discipline, track: sheets(photos('pm-t', 1)), turning: sheets(photos('pm-', 2)) });
    const picks = (flag: 'pick-track' | 'pick-turning') => [...turningPicks(2), { photoId: 'pm-t0', flag, label: 'A' }];
    await sendFromMap(id, picks('pick-track'));
    address(discipline, id);
    await openEditor();
    await sendFromMap(id, picks('pick-turning'));
    exportPdf();
    const dialog = await screen.findByRole('dialog');
    expect(dialog).toHaveTextContent(text('onTrackSheets', 1));
    expect(dialog).not.toHaveTextContent(text('inCandidates', 0));
    expect(generatePDF).not.toHaveBeenCalled();
    await exportAnyway();
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
  });

  it('the same photo before the TRACK PDF: one question, the one about labels', async () => {
    const id = await store({ mode: 'track', discipline: 'precision', track: sheets(photos('pm-t', 1)), turning: sheets(photos('pm-', 9)) });
    await sendFromMap(id, [...turningPicks(10), { photoId: 'pm-t0', label: 'A' }]);
    address('precision', id);
    await openEditor();
    await screen.findByTestId('candidate-thumb-pm-9');
    exportPdf();
    expect(await screen.findByRole('dialog', { name: cs.labelCheck.title })).toBeInTheDocument();
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
  });

  it('a photo returned from set 2 is asked about only while the map marks it', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision', turning: sheets(photos('pm-', 2), photos('pm-b', 1)) });
    await sendFromMap(id, [...turningPicks(2), { photoId: 'pm-b0' }]);
    address('precision', id);
    await openEditor();
    await screen.findByTestId('candidate-thumb-pm-b0');
    exportPdf();
    expect(await screen.findByRole('dialog')).toHaveTextContent(text('inCandidates', 1));

    // As the message above the sheets advises: remove the mark on the map.
    await sendFromMap(id, turningPicks(2));
    await exportAnyway();
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    fireEvent.click(await screen.findByRole('button', { name: cs.candidates.cleanup.keep }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    exportPdf();
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(2));
    expect(screen.getByTestId('candidate-thumb-pm-b0')).toBeInTheDocument(); // Kept all the same.
  });

  it('a photo returned from set 2 has the letter of the map', async () => {
    const id = await store({
      mode: 'track', discipline: 'precision',
      track: sheets(photos('pm-a', 1, { label: '1' }), photos('pm-b', 1, { label: '2' })),
    });
    await sendFromMap(id, [{ photoId: 'pm-a0', flag: 'pick-track', label: '2' }, { photoId: 'pm-b0', flag: 'pick-track', label: '1' }]);
    address('precision', id);
    await openEditor();
    await waitFor(async () => {
      const { sets, candidates } = await onDisk(id);
      expect([...sets.set1.photos, ...candidates!.photos].map(p => `${p.id}:${p.label}`)).toEqual(['pm-a0:2', 'pm-b0:1']);
    });
  });
});

describe('LPH-14 (2026-12-29): photos stranded in set 2 come back when the competition opens', () => {
  const edited = { label: 'TP3', canvasState: makeCanvasState({ brightness: 25, scale: 1.7 }) };

  it.each<Mode>(['track', 'turningpoint'])('from both modes, with their edits, saved once (%s active)', async (mode) => {
    const id = await store({
      mode, discipline: 'precision', tray: photos('t', 1),
      track: sheets(photos('a', 2), photos('b', 2, edited)),
      turning: sheets(photos('c', 1), photos('d', 1, edited)),
    });
    address('precision', id);
    let saves = 0;
    storage.beforeWrite = (w) => { if (w.kind === 'json' && w.name === 'session.json') saves++; };

    const { result, unmount } = await openHook();
    const { session } = result.current;
    const moved = mode === 'track' ? ['b0', 'b1', 'd0'] : ['d0', 'b0', 'b1'];
    expect(ids(session!.candidates!.photos)).toEqual(['t0', ...moved]);
    expect(result.current.returnedFromSet2).toBe(3);
    for (const photo of session!.candidates!.photos.slice(1)) {
      expect(photo).toMatchObject({ ...edited, flag: photo.id.startsWith('b') ? 'pick-track' : 'pick-turning' });
      await expect(fetch(photo.url)).resolves.toBeTruthy(); // viewable, not just listed
    }
    for (const kept of session!.sets.set1.photos) await expect(fetch(kept.url)).resolves.toBeTruthy();

    const disk = await onDisk(id);
    expect(ids(disk.setsTrack!.set1.photos)).toEqual(['a0', 'a1']);
    expect(ids(disk.setsTurning!.set1.photos)).toEqual(['c0']);
    expect([disk.sets, disk.setsTrack!, disk.setsTurning!].flatMap(s => s.set2.photos)).toEqual([]);
    expect(ids(disk.candidates!.photos)).toEqual(['t0', ...moved]);
    expect(saves).toBe(1);

    // The other mode does not bring them back, and the next opening is silent.
    await act(async () => { await result.current.updateSessionMode(mode === 'track' ? 'turningpoint' : 'track'); });
    expect(result.current.session!.sets.set2.photos).toEqual([]);
    act(() => { result.current.dismissReturnedFromSet2(); });
    expect(result.current.returnedFromSet2).toBe(0);
    unmount();
    saves = 0;
    const again = await openHook();
    expect(again.result.current.returnedFromSet2).toBe(0);
    expect(again.result.current.session!.candidates!.photos).toHaveLength(4);
    expect(saves).toBe(0);
  });

  it('changing the discipline back to rally loses nothing', async () => {
    const id = await store({ mode: 'turningpoint', discipline: 'precision', turning: sheets(photos('c', 1), photos('d', 2, edited)) });
    address('precision', id);
    (await openHook()).unmount();

    await recordDiscipline(id, 'rally');
    address('rally', id);
    const { result } = await openHook();
    expect(ids(result.current.session!.candidates!.photos)).toEqual(['d0', 'd1']);
    await act(async () => { await result.current.promoteCandidateToSlot('d0', 'set2', 0); });
    const [placed] = result.current.session!.sets.set2.photos;
    expect(placed).toMatchObject({ id: 'd0', ...edited });
    expect(placed).not.toHaveProperty('flag');
    expect(placed).not.toHaveProperty('returnedFromSet2');
  });

  it('a "no photo" cell in set 2 stays there and is not counted', async () => {
    const [blank] = photos('placeholder-', 1, { isPlaceholder: true, url: '' });
    address('precision', await store({ mode: 'turningpoint', discipline: 'precision', turning: sheets([], [blank, ...photos('d', 1)]) }));
    const { result } = await openHook();
    expect(result.current.returnedFromSet2).toBe(1);
    expect(ids(result.current.session!.candidates!.photos)).toEqual(['d0']);
    expect(ids(result.current.session!.sets.set2.photos)).toEqual(['placeholder-0']);
  });

  it('survives a failed save: the photos are in the tray and the next save writes them', async () => {
    const id = await store({ mode: 'track', discipline: 'precision', track: sheets([], photos('b', 1)) });
    address('precision', id);
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    storage.beforeWrite = (w) => { if (w.kind === 'json' && w.name === 'session.json') throw new Error('disk full'); };
    const { result } = await openHook();
    expect(ids(result.current.session!.candidates!.photos)).toEqual(['b0']);
    expect(ids((await onDisk(id)).sets.set2.photos)).toEqual(['b0']);
    storage.beforeWrite = null;
    await act(async () => { await result.current.flushPersistence(); });
    expect(ids((await onDisk(id)).candidates!.photos)).toEqual(['b0']);
  });

  describe('never on a guess', () => {
    const cases: Array<[string, 'rally' | 'precision' | null, 'rally' | 'precision' | undefined, boolean]> = [
      ['rally', 'rally', 'rally', true],
      ['no discipline known anywhere', null, undefined, true],
      ['an address without a discipline', null, 'precision', true],
      ['an old precision address of a competition that is rally now', 'precision', 'rally', true],
      ['a precision address that names no competition', 'precision', undefined, false],
    ];
    it.each(cases)('%s leaves set 2 alone', async (_name, inAddress, recorded, named) => {
      const id = await store({ mode: 'track', discipline: recorded, track: sheets(photos('a', 1), photos('b', 2)) });
      address(inAddress, named ? id : undefined);
      const { result } = await openHook();
      expect(ids(result.current.session!.sets.set2.photos)).toEqual(['b0', 'b1']);
      expect(ids((await onDisk(id)).sets.set2.photos)).toEqual(['b0', 'b1']);
      expect(result.current.returnedFromSet2).toBe(0);
    });

    it('a competition without a record is precision when its own address says so', async () => {
      address('precision', await store({ mode: 'track', track: sheets([], photos('b', 1)) }));
      const { result } = await openHook();
      expect(result.current.returnedFromSet2).toBe(1);
    });

    /** Open `id` by an address without a discipline, or without anything, as the page does at start. */
    const bootWithoutDiscipline = async (id: string, onMap: 'rally' | 'precision', named = true) => {
      const competitions = await storage.getDirectoryHandle(ROOT, 'competitions', { create: true });
      const compDir = await storage.getDirectoryHandle(competitions, id, { create: true });
      const corridors = await storage.getDirectoryHandle(compDir, 'corridors', { create: true });
      await storage.writeJSON(corridors, 'session.json', { discipline: onMap });
      address(null, named ? id : undefined);
      setBootDiscipline(await resolveBootDiscipline(window.location.search, storage));
      return (await openHook()).result;
    };

    // The third accepted source (owner's decision of 2026-12-29): the user chose
    // precision in Photo Placement, for this very competition.
    it.each([
      ['no record in the list', undefined],
      ['precision in the list', 'precision'],
    ] as const)('the map session read at start is enough with %s', async (_name, recorded) => {
      const id = await store({ mode: 'track', discipline: recorded, track: sheets([], photos('b', 1)) });
      const result = await bootWithoutDiscipline(id, 'precision');
      expect(result.current.returnedFromSet2).toBe(1);
      expect(ids((await onDisk(id)).candidates!.photos)).toEqual(['b0']);
    });

    // 2026-12-30: the start took precision from there and set 2 was hidden without a word.
    it('the map session is enough also when the address names no competition', async () => {
      const id = await store({ mode: 'track', track: sheets(photos('a', 1), photos('b', 2)) });
      const result = await bootWithoutDiscipline(id, 'precision', false);
      expect(result.current.returnedFromSet2).toBe(2);
      expect(ids((await onDisk(id)).candidates!.photos)).toEqual(['b0', 'b1']);
    });

    it.each([
      ['a precision map session of a competition recorded as rally', 'rally', 'precision', true],
      ['a rally map session', undefined, 'rally', true],
      ['a rally map session and an address without a competition', undefined, 'rally', false],
    ] as const)('%s leaves set 2 alone', async (_name, recorded, onMap, named) => {
      const id = await store({ mode: 'track', discipline: recorded, track: sheets([], photos('b', 1)) });
      const result = await bootWithoutDiscipline(id, onMap, named);
      expect(result.current.returnedFromSet2).toBe(0);
      expect(ids((await onDisk(id)).sets.set2.photos)).toEqual(['b0']);
    });
  });

  it.each([['cz', cs], ['en', en]] as const)('says how many, until dismissed (%s)', async (locale, texts) => {
    window.localStorage.setItem('app-locale', locale);
    address('precision', await store({ mode: 'track', discipline: 'precision', turning: sheets([], photos('d', 2)) }));
    await openEditor();
    const message = texts.sets.returnedFromSet2.replace('{{count}}', '2');
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(screen.getByTestId('candidate-thumb-d0')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: texts.common.close }));
    expect(screen.queryByText(message)).toBeNull();
  });

  it('keeps a photo the map no longer sends', async () => {
    const id = await store({ mode: 'track', discipline: 'precision', track: sheets([], photos('pm-', 1)) });
    // The map owns the file, so the editor's own save above did not write it.
    await storage.savePhotoFile({ path: `/competitions/${id}/photos` } as DirectoryHandle, 'pm-0', makeImageFile('pm-0.jpg'));
    await storage.writeJSON({ path: `/competitions/${id}` } as DirectoryHandle, MAP_PICKS_FILENAME, {
      version: 1, updatedAt: '2026-12-01T00:00:00.000Z', picks: [],
    });
    const synced = vi.spyOn(storage, 'readJSON');
    address('precision', id);
    await openEditor();
    await waitFor(() => expect(synced.mock.calls.some(([, name]) => name === MAP_PICKS_FILENAME)).toBe(true));
    await act(async () => { await new Promise(r => setTimeout(r, 50)); });
    expect(ids((await onDisk(id)).candidates!.photos)).toEqual(['pm-0']);
    expect(screen.getByTestId('candidate-thumb-pm-0')).toBeInTheDocument();
  });
});
