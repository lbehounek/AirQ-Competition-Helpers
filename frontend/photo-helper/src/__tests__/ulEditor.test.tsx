/**
 * The editor in an ultralight competition as its user meets it: numbers that run through both
 * sheets, VBT / OB / KBT on the screen and in the PDF, a reminder of missing circles. Real app
 * and storage; only the canvas and the PDF are replaced, because jsdom draws nothing.
 */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, render, screen, waitFor } from '@testing-library/react';
import type { Discipline } from '@airq/shared-discipline';
import type { DirectoryHandle } from '@airq/shared-storage';
import AppApi from '../AppApi';
import { AspectRatioProvider } from '../contexts/AspectRatioContext';
import { I18nProvider } from '../contexts/I18nContext';
import { LabelingProvider } from '../contexts/LabelingContext';
import { LayoutModeProvider } from '../contexts/LayoutModeContext';
import { markTourSeen } from '../onboarding/photoHelperTour';
import { competitionService } from '../services/competitionService';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import type { CompetitionsIndex } from '../types/competition';
import { clickPdf, exportAnyway, pdfQuestion } from './support/pdfExport';
import { OpfsLikeStorage, installBlobUrls, makeImageFile, openAllGates } from './support/opfsLikeStorage';
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
const { generatePDF, generateJointPDF } = vi.hoisted(() => ({ generatePDF: vi.fn(), generateJointPDF: vi.fn() }));
vi.mock('../utils/pdfGenerator', () => ({ generatePDF, generateJointPDF }));
vi.mock('../components/PhotoEditorApi', () => ({
  PhotoEditorApi: ({ photo, label }: { photo: ApiPhoto; label: string }) => <i data-testid="canvas">{`${photo.id}=${label}`}</i>,
}));

// The whole app is slow on a busy machine, see startupAndSaveScreens.test.tsx.
vi.setConfig({ testTimeout: 120_000 });
configure({ asyncUtilTimeout: 15_000 });

beforeEach(() => {
  storage = new OpfsLikeStorage();
  installBlobUrls(storage);
  resetCompetitionServiceCaches(competitionService);
  generatePDF.mockReset();
  generatePDF.mockResolvedValue('fotky.pdf');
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
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

const CIRCLE = { x: 10, y: 10, radius: 5, color: 'red' as const, visible: true };
/** `count` photos `<prefix>0`, `<prefix>1`, …, with a circle unless told otherwise. */
const photos = (prefix: string, count: number, circle = true): ApiPhoto[] => Array.from({ length: count }, (_, i) => ({
  id: `${prefix}${i}`, sessionId: 's', url: '', filename: `${prefix}${i}.jpg`, label: '',
  canvasState: { ...makeCanvasState(), circle: circle ? CIRCLE : null },
}));

/** Store a competition with untouched titles and open the editor on it. Returns its folder. */
async function open(
  mode: ApiPhotoSession['mode'], set1: ApiPhoto[], set2: ApiPhoto[], locale: 'cz' | 'en' = 'cz', discipline: Discipline = 'ul',
): Promise<DirectoryHandle> {
  window.localStorage.setItem('app-locale', locale);
  // Sheets of turning points have no titles.
  const [first, second] = mode === 'track' ? ['SP - TPX', 'TPX - FP'] : ['', ''];
  const sets = { set1: { title: first, photos: set1 }, set2: { title: second, photos: set2 } };
  const none = { set1: { title: '', photos: [] }, set2: { title: '', photos: [] } };
  const { id } = await competitionService.createCompetition('Pohár', {
    id: 's', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    mode, competition_name: 'Pohár', sets, setsTrack: mode === 'track' ? sets : none, setsTurning: mode === 'track' ? none : sets,
    candidates: { photos: [] }, layoutMode: 'portrait',
  });
  const root: DirectoryHandle = { path: '/' };
  const dir: DirectoryHandle = { path: `/competitions/${id}` };
  const index = (await storage.readJSON<CompetitionsIndex>(root, 'competitions-index.json'))!;
  await storage.writeJSON(root, 'competitions-index.json', { ...index, competitions: index.competitions.map(c => ({ ...c, discipline })) });
  const photosDir = await storage.getDirectoryHandle(dir, 'photos', { create: true });
  for (const p of [...set1, ...set2]) await storage.savePhotoFile(photosDir, p.id, makeImageFile(p.filename));
  window.history.replaceState(null, '', `/?${new URLSearchParams({ discipline, competitionId: id })}`);
  render(
    <I18nProvider><AspectRatioProvider><LabelingProvider><LayoutModeProvider><AppApi /></LayoutModeProvider></LabelingProvider></AspectRatioProvider></I18nProvider>,
  );
  await screen.findByTestId('tools-row', {}, { timeout: 30_000 });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 60)); });
  return dir;
}

const onScreen = () => screen.getAllByTestId('canvas').map(el => el.textContent!.split('=')[1]);
/** Titles and labels of the two sheets that went to the PDF. */
const printed = async () => {
  await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
  const [set1, set2] = generatePDF.mock.calls[0] as Array<ApiPhotoSession['sets']['set1']>;
  return [set1, set2].map(({ title, photos: of }) => ({ title, labels: of.map(p => p.label) }));
};
const numbers = (from: number, to: number) => Array.from({ length: to - from + 1 }, (_, i) => String(from + i));

describe('track photos of ultralights (LAA art. 2.8.7)', () => {
  it('have numbers 1 to 20 through both sheets, on the screen and in the PDF, and no choice of letters', async () => {
    await open('track', photos('a', 10), photos('b', 10));
    expect(onScreen()).toEqual(numbers(1, 20));
    expect(document.querySelector('[data-tour="labels"]')).toBeNull();
    expect(screen.getByText('VBT - OBX')).toBeInTheDocument();
    expect(screen.getByText('OBX - KBT')).toBeInTheDocument();
    clickPdf();
    await pdfQuestion('V názvu listu zůstalo OBX', 'VBT - OBX', 'OBX - KBT');
    await exportAnyway();
    expect(await printed()).toEqual([{ title: 'VBT - OBX', labels: numbers(1, 10) }, { title: 'OBX - KBT', labels: numbers(11, 20) }]);
  });

  it('sheet 2 counts on from the last photo of a sheet that is not full', async () => {
    await open('track', photos('a', 7), photos('b', 3));
    expect(onScreen()).toEqual(numbers(1, 10));
    clickPdf();
    await exportAnyway();
    expect((await printed()).map(sheet => sheet.labels)).toEqual([numbers(1, 7), numbers(8, 10)]);
  });

  it('without a circle are listed before the PDF, which can be made all the same', async () => {
    await open('track', [...photos('a', 2), ...photos('bez', 2, false)], []);
    clickPdf();
    await pdfQuestion('2 traťové fotky nemají objekt vyznačený kroužkem', 'Na listech: 3, 4.', 'čl. 2.8.7(a)');
    await exportAnyway();
    expect((await printed())[0].labels).toEqual(numbers(1, 4));
  });

  it('keep the titles nobody touched as they were stored', async () => {
    const dir = await open('track', photos('a', 1), []);
    expect(screen.getByText('VBT - OBX')).toBeInTheDocument();
    const { sets } = (await storage.readJSON<ApiPhotoSession>(dir, 'session.json'))!;
    expect([sets.set1.title, sets.set2.title]).toEqual(['SP - TPX', 'TPX - FP']);
  });
});

describe('turning-point photos', () => {
  it('of ultralights are VBT, OB and KBT in Czech, on the screen and in the PDF', async () => {
    await open('turningpoint', photos('a', 3), []);
    expect(onScreen()).toEqual(['VBT', 'OB1', 'KBT']);
    clickPdf();
    expect((await printed())[0].labels).toEqual(['VBT', 'OB1', 'KBT']);
    // A circle belongs to the objects along the track only.
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it.each<[Discipline, 'cz' | 'en']>([['ul', 'en'], ['rally', 'cz']])('are SP, TP and FP in %s (%s)', async (discipline, locale) => {
    await open('turningpoint', photos('a', 3), [], locale, discipline);
    expect(onScreen()).toEqual(['SP', 'TP1', 'FP']);
    clickPdf();
    expect((await printed())[0].labels).toEqual(['SP', 'TP1', 'FP']);
  });
});
