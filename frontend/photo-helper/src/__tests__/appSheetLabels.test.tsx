/**
 * The letters of the map from map-picks.json to the screen, the edit dialog and the
 * PDF. Regressions of the review of 2026-12-29: UX-02, UX-N02, LPH-07, LPH-N04.
 * Real app, real hook, real providers; only the canvas and the PDF are replaced.
 */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DirectoryHandle } from '@airq/shared-storage';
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
import { OpfsLikeStorage, installBlobUrls, makeImageFile } from './support/opfsLikeStorage';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
type Printed = { photos: ApiPhoto[] };
const { generatePDF } = vi.hoisted(() => ({ generatePDF: vi.fn(async (..._args: unknown[]) => {}) }));
vi.mock('../utils/pdfGenerator', () => ({ generatePDF }));
// jsdom cannot draw; show what would be drawn into the photo instead. The dialog
// renders its canvas in 'large', the grid in a small size.
vi.mock('../components/PhotoEditorApi', () => ({
  PhotoEditorApi: ({ photo, label }: { photo: ApiPhoto; label: string }) => <i data-testid="canvas">{`${photo.id}=${label}`}</i>,
}));

// See startupAndSaveScreens.test.tsx: the whole app is slow on a busy machine.
vi.setConfig({ testTimeout: 120_000 });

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
 * says now: photo id -> letter.
 */
async function open(set1: string[], set2: string[], picks: Record<string, string>, otherLabels: Record<string, string> = {}) {
  const sets = { set1: { title: '', photos: set1.map(photo) }, set2: { title: '', photos: set2.map(photo) } };
  const session: ApiPhotoSession = {
    id: 's', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    mode: 'track', competition_name: 'Cup', sets, setsTrack: sets,
  };
  const { id } = await competitionService.createCompetition('Cup', session);
  const dir: DirectoryHandle = { path: `/competitions/${id}` };
  for (const p of [...sets.set1.photos, ...sets.set2.photos]) {
    await storage.savePhotoFile({ path: `${dir.path}/photos` }, p.id, makeImageFile(p.filename));
  }
  await writePicks(dir, picks, otherLabels);
  const sessionWrites: ApiPhotoSession[] = [];
  storage.beforeWrite = write => {
    if (write.kind === 'json' && write.name === 'session.json') sessionWrites.push(write.data as ApiPhotoSession);
  };
  render(
    <I18nProvider><AspectRatioProvider><LabelingProvider><LayoutModeProvider><AppApi /></LayoutModeProvider></LabelingProvider></AspectRatioProvider></I18nProvider>,
  );
  await screen.findByRole('button', { name: exportName }, { timeout: 30_000 });
  return { dir, sessionWrites };
}

const writePicks = (dir: DirectoryHandle, picks: Record<string, string>, otherLabels: Record<string, string>) =>
  storage.writeJSON(dir, 'map-picks.json', {
    version: 1, updatedAt: 'now', otherLabels,
    picks: Object.entries(picks).map(([photoId, label]) => ({
      photoId, filename: `${photoId}.jpg`, flag: 'pick-track', ...(label ? { label } : {}),
    })),
  });

const exportName = cs.actions.generatePdf;
const onScreen = () => screen.getAllByTestId('canvas').map(canvas => canvas.textContent);
/** What the last PDF was asked to print. */
const printed = () => {
  const [set1, set2] = generatePDF.mock.calls.at(-1)! as unknown as [Printed, Printed];
  return [...set1.photos, ...set2.photos].map(p => `${p.id}=${p.label}`);
};
/** Waits: right after a dialog closes, the page behind it is still hidden from roles. */
const clickExport = async () => fireEvent.click(await screen.findByRole('button', { name: exportName }));

describe('labels from the map to the paper', () => {
  it('UX-02 2026-12-29: a swap on the map reaches placed photos, with one save and no duplicate on the way', async () => {
    const { sessionWrites } = await open(['pm-1:A', 'pm-2:B'], ['pm-3:C'], { 'pm-1': 'B', 'pm-2': 'A', 'pm-3': 'C' });
    await waitFor(() => expect(onScreen()).toEqual(['pm-1=B', 'pm-2=A', 'pm-3=C']));
    await waitFor(() => expect(sessionWrites.length).toBeGreaterThan(0));
    const saved = sessionWrites.map(s => s.sets.set1.photos.map(p => p.label).join(''));
    expect(new Set(saved)).toEqual(new Set(['BA']));
    expect(sessionWrites).toHaveLength(1);

    await clickExport();
    await waitFor(() => expect(generatePDF).toHaveBeenCalled());
    expect(printed()).toEqual(['pm-1=B', 'pm-2=A', 'pm-3=C']);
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
    await waitFor(() => expect(generatePDF).toHaveBeenCalled());
    expect(printed()).toEqual(expected);
  });

  it('locks letters / numbers while the map gives the letters, and says why', async () => {
    const { dir } = await open(['pm-1:A'], [], { 'pm-1': 'A' });
    const numbers = () => screen.getByRole('button', { name: cs.photoLabels.types.numbers.name });
    await waitFor(() => expect(numbers()).toBeDisabled());
    expect(screen.getByText(cs.photoLabels.fromMap)).toBeInTheDocument();

    // The user removes the letters on the map and comes back.
    await writePicks(dir, { 'pm-1': '' }, {});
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
    await waitFor(() => expect(onScreen()).toEqual(['pm-1=A', 'pm-3=B']));
    await clickExport();
    const dialog = await screen.findByRole('dialog', { name: cs.labelCheck.title });
    expect(within(dialog).getByText(cs.labelCheck.notInAnswerSheet)).toBeInTheDocument();
    expect(within(dialog).getByText('Sada 1, 2. fotka: pm-3.jpg (vytiskne se B)')).toBeInTheDocument();
    expect(within(dialog).queryByText(/pm-1\.jpg/)).toBeNull();
    expect(generatePDF).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: cs.labelCheck.back }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(generatePDF).not.toHaveBeenCalled();

    await clickExport();
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: cs.labelCheck.exportAnyway }));
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    expect(printed()).toEqual(['pm-1=A', 'pm-3=B']);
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
