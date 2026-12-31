/**
 * The letters of the map from map-picks.json to the screen, the edit dialog and the
 * PDF. Regressions of the review of 2026-12-29: UX-02, UX-N02, LPH-07, LPH-N04, and
 * of the review of that fix: letters of plain markers, a stale map before the PDF, a
 * re-categorised photo.
 * Real app, real hook, real providers; only the canvas and the PDF are replaced.
 */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { competitionTab, type DirectoryHandle } from '@airq/shared-storage';
import AppApi from '../AppApi';
import { AspectRatioProvider } from '../contexts/AspectRatioContext';
import { I18nProvider } from '../contexts/I18nContext';
import { LabelingProvider } from '../contexts/LabelingContext';
import { LayoutModeProvider } from '../contexts/LayoutModeContext';
import cs from '../locales/cs.json';
import { markTourSeen } from '../onboarding/photoHelperTour';
import { competitionService } from '../services/competitionService';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';
import { InMemoryStorage } from './support/inMemoryStorage';
import { OpfsLikeStorage, installBlobUrls, makeGate, makeImageFile, openAllGates } from './support/opfsLikeStorage';
import { TO_FIX, pdfButton, pdfQuestion } from './support/pdfExport';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
type Printed = { photos: ApiPhoto[] };
const { generatePDF } = vi.hoisted(() => ({ generatePDF: vi.fn(async (..._args: unknown[]) => 'fotky-trati.pdf') }));
vi.mock('../utils/pdfGenerator', () => ({ generatePDF }));
// jsdom cannot draw; show what would be drawn into the photo instead. The dialog
// renders its canvas in 'large', the grid in a small size.
vi.mock('../components/PhotoEditorApi', () => ({
  PhotoEditorApi: ({ photo, label }: { photo: ApiPhoto; label: string }) => <i data-testid="canvas">{`${photo.id}=${label}`}</i>,
}));

// See startupAndSaveScreens.test.tsx: the whole app is slow on a busy machine.
vi.setConfig({ testTimeout: 120_000 });
// The page behind a closing dialog stays hidden from roles while the dialog fades. On a
// busy machine that took longer than the default 1 s of `findBy…`, and the suite failed
// although the app was right (2026-12-29).
configure({ asyncUtilTimeout: 15_000 });

beforeEach(() => {
  storage = new OpfsLikeStorage();
  installBlobUrls(storage);
  resetCompetitionServiceCaches(competitionService);
  generatePDF.mockClear();
  window.localStorage.clear();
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
  vi.restoreAllMocks();
});

/** `'pm-1:C'` = a map photo that came with the letter C. */
const photo = (spec: string): ApiPhoto => {
  const [id, label = ''] = spec.split(':');
  return { id, sessionId: 's', url: '', filename: `${id}.jpg`, label, canvasState: makeCanvasState() };
};

/**
 * Open the editor on a saved competition with these sheets. `picks` is what the map
 * says now: photo id -> letter; `rest` null = the map never wrote its file.
 */
async function open(set1: string[], set2: string[], picks: Record<string, string>, rest: RestOfMap | null = {}) {
  const sets = { set1: { title: '', photos: set1.map(photo) }, set2: { title: '', photos: set2.map(photo) } };
  const session: ApiPhotoSession = {
    id: 's', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    mode: 'track', competition_name: 'Cup', sets, setsTrack: sets, layoutMode: 'landscape',
  };
  const { id } = await competitionService.createCompetition('Cup', session);
  const dir: DirectoryHandle = { path: `/competitions/${id}` };
  for (const p of [...sets.set1.photos, ...sets.set2.photos]) {
    await storage.savePhotoFile({ path: `${dir.path}/photos` }, p.id, makeImageFile(p.filename));
  }
  if (rest) await writePicks(dir, picks, rest);
  const sessionWrites: ApiPhotoSession[] = [];
  storage.beforeWrite = write => {
    if (write.kind === 'json' && write.name === 'session.json') sessionWrites.push(write.data as ApiPhotoSession);
  };
  const reads = watchMapReads();
  render(
    <I18nProvider><AspectRatioProvider><LabelingProvider><LayoutModeProvider><AppApi /></LayoutModeProvider></LabelingProvider></AspectRatioProvider></I18nProvider>,
  );
  await waitFor(() => expect(pdfButton()).toBeInTheDocument(), { timeout: 30_000 });
  // The sync of the opening has to be over, or a test about a LATER one could be
  // served by it. The screen cannot tell: the saved letters are often the same.
  await waitFor(() => expect(reads.count).toBe(1), { timeout: 30_000 });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 20)); });
  return { dir, sessionWrites };
}

/** What the file says beyond the letters of the picks. */
interface RestOfMap {
  otherLabels?: Record<string, string>;
  markerLabels?: string[];
  /** Picks that are turning-point photos; the others are track photos. */
  turning?: string[];
}

const writePicks = (
  dir: DirectoryHandle, picks: Record<string, string>, { otherLabels = {}, markerLabels = [], turning = [] }: RestOfMap = {},
) =>
  storage.writeJSON(dir, 'map-picks.json', {
    version: 1, updatedAt: 'now', otherLabels, markerLabels,
    picks: Object.entries(picks).map(([photoId, label]) => ({
      photoId, filename: `${photoId}.jpg`, flag: turning.includes(photoId) ? 'pick-turning' : 'pick-track', ...(label ? { label } : {}),
    })),
  });

/** Count the reads of map-picks.json from now on; `fail` makes them reject. */
const watchMapReads = ({ fail = false } = {}) => {
  const reads = { count: 0 };
  storage.beforeRead = read => {
    if (read.kind !== 'json' || read.name !== 'map-picks.json') return;
    reads.count++;
    if (fail) throw new Error('disk error');
  };
  return reads;
};
/** The labels on screen are these. */
const synced = (...shown: string[]) => waitFor(() => expect(onScreen()).toEqual(shown));
const checkDialog = () => pdfQuestion(cs.labelCheck.title);
const exportAnyway = (dialog: HTMLElement) =>
  fireEvent.click(within(dialog).getByRole('button', { name: cs.pdfCheck.exportAnyway }));

const onScreen = () => screen.getAllByTestId('canvas').map(canvas => canvas.textContent);
/** What the last PDF was asked to print. */
const printed = () => {
  const [set1, set2] = generatePDF.mock.calls.at(-1)! as unknown as [Printed, Printed];
  return [...set1.photos, ...set2.photos].map(p => `${p.id}=${p.label}`);
};
/** Waits: right after a dialog closes, the page behind it is still hidden from roles. */
const clickExport = async () => {
  await waitFor(() => expect(pdfButton()).toBeEnabled());
  fireEvent.click(pdfButton());
};

describe('labels from the map to the paper', () => {
  it('UX-02 2026-12-29: a swap on the map reaches placed photos, with one save and no duplicate on the way', async () => {
    const { sessionWrites } = await open(['pm-1:A', 'pm-2:B'], ['pm-3:C'], { 'pm-1': 'B', 'pm-2': 'A', 'pm-3': 'C' });
    await waitFor(() => expect(onScreen()).toEqual(['pm-1=B', 'pm-2=A', 'pm-3=C']));
    await waitFor(() => expect(sessionWrites.length).toBeGreaterThan(0));
    const saved = sessionWrites.map(s => s.sets.set1.photos.map(p => p.label).join(''));
    expect(new Set(saved)).toEqual(new Set(['BA']));
    // The second one: this session is from before the wishes of the map were remembered.
    await waitFor(() => expect(sessionWrites).toHaveLength(2));
    expect(sessionWrites[1].mapPicks).toHaveLength(3);

    await clickExport();
    await waitFor(() => expect(generatePDF).toHaveBeenCalled());
    expect(printed()).toEqual(['pm-1=B', 'pm-2=A', 'pm-3=C']);
    // The export has read the map again, and nothing was new.
    expect(sessionWrites).toHaveLength(2);
  });

  it('UX-N02, LPH-07 2026-12-29: grid, edit dialog and PDF show the same labels', async () => {
    await open(['pm-1:C', 'own-1'], ['pm-2:A', 'own-2'], { 'pm-1': 'C', 'pm-2': 'A' });
    const expected = ['pm-1=C', 'own-1=B', 'pm-2=A', 'own-2=D'];
    await waitFor(() => expect(onScreen()).toEqual(expected));

    // The first photo of set 2, then the next one with the arrow key.
    fireEvent.click(screen.getAllByTestId('canvas')[2]);
    const dialogCanvas = () => onScreen().filter((_, i, all) => all.length > 4 && i === all.length - 1);
    await waitFor(() => expect(dialogCanvas()).toEqual(['pm-2=A']));
    fireEvent.keyDown(window, { key: 'ArrowRight' });
    await waitFor(() => expect(dialogCanvas()).toEqual(['own-2=D']));
    fireEvent.keyDown(screen.getByRole('presentation'), { key: 'Escape' });
    await waitFor(() => expect(onScreen()).toEqual(expected));

    await clickExport();
    // The gap on the first sheet is mentioned, the labels are not.
    expect(await pdfQuestion()).not.toHaveTextContent(cs.labelCheck.title);
    exportAnyway(screen.getByRole('dialog'));
    await waitFor(() => expect(generatePDF).toHaveBeenCalled());
    expect(printed()).toEqual(expected);
  });

  it('locks letters / numbers while the map gives the letters, and says why', async () => {
    const { dir } = await open(['pm-1:A'], [], { 'pm-1': 'A' });
    fireEvent.click(await screen.findByRole('button', { name: cs.sheetSettings.title }));
    const numbers = () => screen.getByRole('button', { name: cs.photoLabels.types.numbers.name });
    await waitFor(() => expect(numbers()).toBeDisabled());
    expect(screen.getByText(cs.photoLabels.fromMap)).toBeInTheDocument();

    // The user removes the letters on the map and comes back.
    await writePicks(dir, { 'pm-1': '' });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(numbers()).toBeEnabled());
    expect(screen.queryByText(cs.photoLabels.fromMap)).toBeNull();
    fireEvent.click(numbers());
    await waitFor(() => expect(onScreen()).toEqual(['pm-1=1']));
  });
});

describe('the check before the PDF', () => {
  it('lists what would be wrong and exports only when told to', async () => {
    // pm-3 lost its letter on the map after it was placed.
    await open(['pm-1:A', 'pm-3:D'], [], { 'pm-1': 'A', 'pm-3': '' });
    await waitFor(() => expect(onScreen()).toEqual(['pm-1=A', 'pm-3=']));
    await clickExport();
    const dialog = await pdfQuestion(cs.labelCheck.title);
    expect(within(dialog).getByText(cs.labelCheck.unlabelled)).toBeInTheDocument();
    expect(within(dialog).getByText('Sada 1, 2. fotka: pm-3.jpg')).toBeInTheDocument();
    expect(within(dialog).queryByText(/pm-1\.jpg/)).toBeNull();
    expect(generatePDF).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: TO_FIX }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(generatePDF).not.toHaveBeenCalled();

    await clickExport();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: cs.pdfCheck.exportAnyway }));
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    expect(printed()).toEqual(['pm-1=A', 'pm-3=']);
  });

  it('asks nothing when the map gives no letters at all', async () => {
    await open(['pm-1', 'own-1'], ['pm-2'], { 'pm-1': '', 'pm-2': '' });
    await waitFor(() => expect(onScreen()).toEqual(['pm-1=A', 'own-1=B', 'pm-2=C']));
    await clickExport();
    await waitFor(() => expect(generatePDF).toHaveBeenCalled());
    expect(printed()).toEqual(['pm-1=A', 'own-1=B', 'pm-2=C']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('letters of markers without a photo (2026-12-29)', () => {
  it('never labels a photo from the map with one: it is reported as having no letter', async () => {
    // Printed A and B before, and the judges would score them by the lines of the markers.
    await open(['pm-1', 'pm-2'], [], { 'pm-1': '', 'pm-2': '' }, { markerLabels: ['A', 'B'] });
    await waitFor(() => expect(onScreen()).toEqual(['pm-1=', 'pm-2=']));
    await clickExport();
    const dialog = await checkDialog();
    expect(within(dialog).getByText(cs.labelCheck.unlabelled)).toBeInTheDocument();
    expect(within(dialog).getAllByRole('listitem').map(item => item.textContent)).toEqual([
      'Sada 1, 1. fotka: pm-1.jpg', 'Sada 1, 2. fotka: pm-2.jpg',
    ]);
    exportAnyway(dialog);
    await waitFor(() => expect(generatePDF).toHaveBeenCalled());
    expect(printed()).toEqual(['pm-1=', 'pm-2=']);
  });

  it('asks about a photo added in the editor that prints one, next to photos from the map', async () => {
    await open(['pm-1:A', 'pm-2:B', 'own-1'], [], { 'pm-1': 'A', 'pm-2': 'B' }, { markerLabels: ['C'] });
    await synced('pm-1=A', 'pm-2=B', 'own-1=C');
    await clickExport();
    const dialog = await checkDialog();
    expect(within(dialog).getByText(cs.labelCheck.onMarker)).toBeInTheDocument();
    expect(within(dialog).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Sada 1, 3. fotka: own-1.jpg (vytiskne se C)']);
    exportAnyway(dialog);
    await waitFor(() => expect(generatePDF).toHaveBeenCalled());
    expect(printed()).toEqual(['pm-1=A', 'pm-2=B', 'own-1=C']);
  });

  it('changes nothing for sheets with only photos added in the editor', async () => {
    await open(['own-1', 'own-2'], ['own-3'], {}, { markerLabels: ['A', 'B', 'C'] });
    await clickExport();
    // The gap on the first sheet is mentioned, the labels are not.
    expect(await pdfQuestion()).not.toHaveTextContent(cs.labelCheck.title);
    exportAnyway(screen.getByRole('dialog'));
    await waitFor(() => expect(generatePDF).toHaveBeenCalled());
    expect(printed()).toEqual(['own-1=A', 'own-2=B', 'own-3=C']);
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: cs.sheetSettings.title }));
    expect(screen.getByRole('button', { name: cs.photoLabels.types.numbers.name })).toBeEnabled();
  });
});

describe('a map changed in the window next to the editor (2026-12-29)', () => {
  // No `visibilitychange` in any of these: neither window is ever hidden.
  it('prints the letters the map has at the moment of the export', async () => {
    const { dir } = await open(['pm-1:A', 'pm-2:B'], [], { 'pm-1': 'A', 'pm-2': 'B' });
    await synced('pm-1=A', 'pm-2=B');
    await writePicks(dir, { 'pm-1': 'B', 'pm-2': 'A' });
    await clickExport();
    await waitFor(() => expect(generatePDF).toHaveBeenCalled());
    expect(printed()).toEqual(['pm-1=B', 'pm-2=A']);
  });

  it('checks what the map says at the moment of the export, also after "export anyway"', async () => {
    const { dir } = await open(['pm-1:A', 'pm-2:B'], [], { 'pm-1': 'A', 'pm-2': 'B' });
    await synced('pm-1=A', 'pm-2=B');
    await writePicks(dir, { 'pm-1': '', 'pm-2': 'B' });
    await clickExport();
    const dialog = await checkDialog();
    expect(within(dialog).getByText('Sada 1, 1. fotka: pm-1.jpg')).toBeInTheDocument();

    // While the question is open, another photo loses its letter: that was not agreed to.
    await writePicks(dir, { 'pm-1': '', 'pm-2': '' }, { markerLabels: ['A'] });
    exportAnyway(dialog);
    await waitFor(() => expect(screen.getByText('Sada 1, 2. fotka: pm-2.jpg')).toBeInTheDocument());
    expect(generatePDF).not.toHaveBeenCalled();
    exportAnyway(await checkDialog());
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    expect(printed()).toEqual(['pm-1=', 'pm-2=']);
  });

  it('refreshes the screen on focus, and reads once when focus and visibilitychange come together', async () => {
    const { dir } = await open(['pm-1:A', 'pm-2:B'], [], { 'pm-1': 'A', 'pm-2': 'B' });
    await synced('pm-1=A', 'pm-2=B');
    await writePicks(dir, { 'pm-1': 'B', 'pm-2': 'A' });
    const reads = watchMapReads();
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await synced('pm-1=B', 'pm-2=A');
    expect(reads.count).toBe(1);

    await writePicks(dir, { 'pm-1': 'C', 'pm-2': 'A' });
    // Separate tasks, as in a browser: the first event must not have started a read yet.
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'));
      await new Promise(resolve => setTimeout(resolve, 5));
      window.dispatchEvent(new Event('focus'));
    });
    await synced('pm-1=C', 'pm-2=A');
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(reads.count).toBe(2);
  });

  it('an unreadable map file does not block the PDF, but says that the labels may be old', async () => {
    await open(['pm-1:A'], [], { 'pm-1': 'A' });
    await synced('pm-1=A');
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const reads = watchMapReads({ fail: true });
    await clickExport();
    await waitFor(() => expect(generatePDF).toHaveBeenCalled());
    expect(reads.count).toBe(1);
    expect(printed()).toEqual(['pm-1=A']);
    expect(await screen.findByText(cs.pdf.mapNotRead)).toBeInTheDocument();
  });

  it('a missing map file does not block the PDF; without photos from the map nothing is said', async () => {
    await open(['own-1'], [], {}, null);
    await clickExport();
    await waitFor(() => expect(generatePDF).toHaveBeenCalled());
    expect(printed()).toEqual(['own-1=A']);
    expect(screen.queryByText(cs.pdf.mapNotRead)).toBeNull();
  });
});

describe('a placed photo re-categorised on the map (2026-12-29)', () => {
  it('is listed: its line in the answer sheet is empty', async () => {
    await open(['pm-1:A', 'pm-2:B'], [], { 'pm-1': 'A', 'pm-2': 'B' }, { turning: ['pm-1'] });
    await synced('pm-1=A', 'pm-2=B');
    await clickExport();
    const dialog = await checkDialog();
    expect(within(dialog).getByText(cs.labelCheck.notMeasured)).toBeInTheDocument();
    expect(within(dialog).getAllByRole('listitem').map(item => item.textContent)).toEqual(['Sada 1, 1. fotka: pm-1.jpg (vytiskne se A)']);
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('a photo that is only no longer selected keeps its distance, so nothing is asked', async () => {
    await open(['pm-1:A', 'pm-2:B'], [], { 'pm-2': 'B' }, { otherLabels: { 'pm-1': 'A' } });
    await synced('pm-1=A', 'pm-2=B');
    await clickExport();
    await waitFor(() => expect(generatePDF).toHaveBeenCalled());
    expect(printed()).toEqual(['pm-1=A', 'pm-2=B']);
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});

describe('together with one tab per competition and saving to a file (2026-12-30)', () => {
  /** Hold every reading of the map until the gate is opened. */
  const holdMap = () => {
    const gate = makeGate();
    const held = { count: 0, open: gate.open };
    storage.beforeRead = read => {
      if (read.kind !== 'json' || read.name !== 'map-picks.json') return;
      held.count++;
      return gate.opened;
    };
    return held;
  };

  it('a tab that lost the competition while the map was being read prints nothing', async () => {
    const { dir } = await open(['pm-1:A'], [], { 'pm-1': 'A' });
    const map = holdMap();
    await clickExport();
    await waitFor(() => expect(map.count).toBe(1));

    // What the gate around the app does: the app goes away, its click is still running.
    vi.spyOn(competitionTab, 'getState').mockReturnValue({ phase: 'moved', reason: 'take-over', saved: true });
    cleanup();
    await writePicks(dir, { 'pm-1': 'C' });
    // The sync gives up only after five seconds; then the export used to go on.
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    try {
      map.open();
      await vi.advanceTimersByTimeAsync(10_000);
    } finally {
      vi.useRealTimers();
    }
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('the file is made from what the last look at the map brought', async () => {
    const { dir } = await open(['pm-1:A'], [], { 'pm-1': 'A' });
    await writePicks(dir, { 'pm-1': 'C' });
    const map = holdMap();
    fireEvent.click(screen.getByTestId('competition-menu'));
    fireEvent.click(await screen.findByText('Uložit soutěž do souboru'));
    await waitFor(() => expect(map.count).toBe(1));

    /** The letter in the stored session, whenever somebody reads it for the file. */
    const readForFile: string[] = [];
    const holdRead = storage.beforeRead!;
    storage.beforeRead = async read => {
      await holdRead(read);
      if (read.kind !== 'json' || read.name !== 'session.json' || read.path !== dir.path) return;
      const stored = await InMemoryStorage.prototype.readJSON.call(storage, dir, 'session.json') as ApiPhotoSession;
      readForFile.push(stored.sets.set1.photos[0].label);
    };
    map.open();
    await screen.findByText(/^Soubor je připravený/);
    expect(new Set(readForFile)).toEqual(new Set(['C']));
  });
});
