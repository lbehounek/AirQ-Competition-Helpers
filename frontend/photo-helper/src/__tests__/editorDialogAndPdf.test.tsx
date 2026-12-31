/**
 * The photo dialog and the PDF as a person meets them: findings of the UX walk of
 * 2026-12-31. Real app, real hook, real providers and real controls; only the canvas
 * and the PDF are replaced, because jsdom draws nothing.
 */
import '@testing-library/jest-dom/vitest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';
import { OpfsLikeStorage, installBlobUrls, makeImageFile, openAllGates } from './support/opfsLikeStorage';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
const { generatePDF } = vi.hoisted(() => ({ generatePDF: vi.fn() }));
vi.mock('../utils/pdfGenerator', () => ({ generatePDF }));
vi.mock('../components/PhotoEditorApi', () => ({
  PhotoEditorApi: ({ photo, label, size }: { photo: ApiPhoto; label: string; size?: string }) => (
    <i data-testid={size === 'large' ? 'dialog-photo' : 'canvas'} data-brightness={photo.canvasState.brightness}>{`${photo.id}=${label}`}</i>
  ),
}));

// The whole app is slow on a busy machine, see startupAndSaveScreens.test.tsx.
vi.setConfig({ testTimeout: 120_000 });
configure({ asyncUtilTimeout: 15_000 });

beforeEach(() => {
  storage = new OpfsLikeStorage();
  installBlobUrls(storage);
  resetCompetitionServiceCaches(competitionService);
  generatePDF.mockReset();
  generatePDF.mockResolvedValue('fotky-trati-pohar.pdf');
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
  vi.restoreAllMocks();
});

type Sets = ApiPhotoSession['sets'];
const photo = (id: string, extra: Partial<ApiPhoto> = {}): ApiPhoto =>
  ({ id, sessionId: 's', url: '', filename: `${id}.jpg`, label: '', canvasState: makeCanvasState(), ...extra });
/** `count` photos `<prefix>0`, `<prefix>1`, … */
const photos = (prefix: string, count: number): ApiPhoto[] => Array.from({ length: count }, (_, i) => photo(`${prefix}${i}`));
const sheets = (set1: ApiPhoto[] = [], set2: ApiPhoto[] = [], titles = ['SP - TP5', 'TP5 - FP']): Sets =>
  ({ set1: { title: titles[0], photos: set1 }, set2: { title: titles[1], photos: set2 } });

interface Stored {
  mode?: ApiPhotoSession['mode'];
  discipline?: 'rally' | 'precision';
  track?: Sets;
  turning?: Sets;
  tray?: ApiPhoto[];
}

/** Store a competition with the files of its photos and open the editor on it. Returns its folder. */
async function open({ mode = 'track', discipline = 'rally', track = sheets(), turning = sheets(), tray = [] }: Stored) {
  const { id } = await competitionService.createCompetition('Pohár', {
    id: 's', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    mode, competition_name: 'Pohár', sets: mode === 'track' ? track : turning, setsTrack: track, setsTurning: turning,
    candidates: { photos: tray }, layoutMode: 'landscape',
  });
  const root: DirectoryHandle = { path: '/' };
  const dir: DirectoryHandle = { path: `/competitions/${id}` };
  const index = (await storage.readJSON<CompetitionsIndex>(root, 'competitions-index.json'))!;
  await storage.writeJSON(root, 'competitions-index.json', { ...index, competitions: index.competitions.map(c => ({ ...c, discipline })) });
  const photosDir = await storage.getDirectoryHandle(dir, 'photos', { create: true });
  for (const p of [track, turning].flatMap(s => [...s.set1.photos, ...s.set2.photos]).concat(tray)) {
    if (!p.isPlaceholder) await storage.savePhotoFile(photosDir, p.id, makeImageFile(p.filename));
  }
  window.history.replaceState(null, '', `/?${new URLSearchParams({ discipline, competitionId: id })}`);
  render(
    <I18nProvider><AspectRatioProvider><LabelingProvider><LayoutModeProvider><AppApi /></LayoutModeProvider></LabelingProvider></AspectRatioProvider></I18nProvider>,
  );
  await screen.findByTestId('tools-row', {}, { timeout: 30_000 });
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 60)); });
  return dir;
}
const onDisk = async (dir: DirectoryHandle) => (await storage.readJSON<ApiPhotoSession>(dir, 'session.json'))!;

/** Open the dialog on the photo with this index on the sheets. */
async function openPhoto(index: number) {
  fireEvent.click(screen.getAllByTestId('canvas')[index]);
  return screen.findByTestId('dialog-photo');
}
/** The slider whose range is this; the range is unique per control of the dialog. */
const slider = (min: number, max: number) =>
  [...document.querySelectorAll<HTMLInputElement>('input[type="range"]')].find(el => el.min === String(min) && el.max === String(max))!;

describe('2. an arrow key belongs to the control that has the focus (2026-12-31)', () => {
  it('on a slider it changes that photo only, and does not go to the next one', async () => {
    const dir = await open({ track: sheets(photos('p', 3)) });
    expect(await openPhoto(0)).toHaveTextContent('p0=A');
    slider(-100, 100).focus();
    for (let i = 0; i < 3; i++) fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(screen.getByTestId('dialog-photo')).toHaveTextContent('p0=A');
    // Only the first photo was edited; before, the three presses edited three photos.
    await waitFor(async () => expect((await onDisk(dir)).sets.set1.photos.map(p => p.canvasState.brightness)).toEqual([3, 0, 0]));
  });

  it('nor in the field of a typed value', async () => {
    await open({ track: sheets(photos('p', 3)) });
    await openPhoto(0);
    fireEvent.click(within(screen.getByRole('presentation')).getAllByText('100%').find(el => el.tagName !== 'BUTTON')!);
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowRight' });
    expect(document.activeElement).toHaveProperty('tagName', 'INPUT');
    expect(screen.getByTestId('dialog-photo')).toHaveTextContent('p0=A');
  });

  it('elsewhere it goes to the next photo, but not together with Alt, which is Back in the browser', async () => {
    await open({ track: sheets(photos('p', 3)) });
    await openPhoto(0);
    fireEvent.keyDown(document.body, { key: 'ArrowRight', altKey: true });
    expect(screen.getByTestId('dialog-photo')).toHaveTextContent('p0=A');
    fireEvent.keyDown(document.body, { key: 'ArrowRight' });
    expect(screen.getByTestId('dialog-photo')).toHaveTextContent('p1=B');
    fireEvent.keyDown(document.body, { key: 'ArrowLeft' });
    expect(screen.getByTestId('dialog-photo')).toHaveTextContent('p0=A');
  });
});
