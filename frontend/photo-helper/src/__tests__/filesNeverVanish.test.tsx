/**
 * Files the editor does not take must never disappear without a word. Regressions of
 * 2026-12-29:
 *
 *  - LPH-12   a drop with more photos than free places was thrown away as a whole, and
 *             a single slot added every dropped photo twice
 *  - UX-03    HEIC photos from an iPhone, too large, empty and other files were left
 *             out silently
 *  - LPH-N10  the native window of the Windows app cut the selection to the number of
 *             free places
 *
 * Every way in is tried with the same mix of good and bad files. The real hook, service
 * and app run on a storage double; the Windows half also runs the real main process
 * and preload script over real files.
 */
import '@testing-library/jest-dom/vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, configure, createEvent, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import type { DirectoryHandle } from '@airq/shared-storage';
import { startMainProcess } from '../../../desktop/__tests__/support/mainProcess.js';
import AppApi from '../AppApi';
import { AspectRatioProvider } from '../contexts/AspectRatioContext';
import { I18nProvider } from '../contexts/I18nContext';
import { LabelingProvider } from '../contexts/LabelingContext';
import { LayoutModeProvider } from '../contexts/LayoutModeContext';
import cs from '../locales/cs.json';
import { markTourSeen } from '../onboarding/photoHelperTour';
import { competitionService } from '../services/competitionService';
import { setBootDiscipline } from '../utils/parseDiscipline';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';
import { OpfsLikeStorage, installBlobUrls, makeImageFile, makeImageFiles, openAllGates } from './support/opfsLikeStorage';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
// jsdom cannot decode or draw images; the canvas has its own tests.
vi.mock('../components/PhotoEditorApi', () => ({ PhotoEditorApi: () => null }));

// Mounting the whole app takes seconds on a busy machine.
vi.setConfig({ testTimeout: 120_000 });
configure({ asyncUtilTimeout: 15_000 });

type Mode = ApiPhotoSession['mode'];

/** Photos already in the competition, `<prefix>0.jpg`, `<prefix>1.jpg`, … */
const photos = (prefix: string, count: number): ApiPhoto[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `${prefix}${i}`, sessionId: 's', url: URL.createObjectURL(makeImageFile(`${prefix}${i}.jpg`)),
    label: '', filename: `${prefix}${i}.jpg`, canvasState: makeCanvasState(),
  }));

let competitionId: string;

const Providers = ({ children }: { children: ReactNode }) => (
  <I18nProvider>
    <AspectRatioProvider>
      <LabelingProvider>
        <LayoutModeProvider>{children}</LayoutModeProvider>
      </LabelingProvider>
    </AspectRatioProvider>
  </I18nProvider>
);

/** The editor on a stored competition with `onSheet` photos on the first sheet. */
async function openEditor(
  { mode = 'track', onSheet = 0, tray = 0, discipline = 'precision' }:
  { mode?: Mode; onSheet?: number; tray?: number; discipline?: 'precision' | 'rally' } = {},
) {
  const sets = { set1: { title: '', photos: photos('s', onSheet) }, set2: { title: '', photos: [] } };
  const none = { set1: { title: '', photos: [] }, set2: { title: '', photos: [] } };
  const { id } = await competitionService.createCompetition('Závod', {
    id: 's', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    mode, competition_name: 'Závod', sets,
    setsTrack: mode === 'track' ? sets : none, setsTurning: mode === 'track' ? none : sets,
    candidates: { photos: photos('t', tray) },
  });
  competitionId = id;
  window.history.replaceState(null, '', `/?discipline=${discipline}&competitionId=${id}`);
  render(<Providers><AppApi /></Providers>);
  await screen.findByTestId('tools-row');
}

/** Names of the photos on both sheets and in Candidates, as saved. */
async function saved() {
  const s = (await storage.readJSON<ApiPhotoSession>(
    { path: `/competitions/${competitionId}` } as DirectoryHandle, 'session.json',
  ))!;
  const names = (list: ApiPhoto[] | undefined) => (list ?? []).map(p => p.filename);
  return { set1: names(s.sets.set1.photos), set2: names(s.sets.set2.photos), tray: names(s.candidates?.photos) };
}

/** A file whose first bytes and size are given; the name follows, so contents differ. */
function makeFile(name: string, type: string, head: number[] | string, size?: number): File {
  const start = typeof head === 'string' ? new TextEncoder().encode(head) : new Uint8Array(head);
  const file = new File([start, name], name, { type });
  if (size !== undefined) Object.defineProperty(file, 'size', { value: size });
  return file;
}
const JPEG = [0xff, 0xd8, 0xff];
const HEIC = '\0\0\0\x18ftypheic\0\0\0\0mif1';
const MB = 1024 * 1024;

/** What people really drop: photos among files the editor cannot take. */
const mixedFiles = () => [
  makeFile('dobra.jpg', 'image/jpeg', JPEG),
  makeFile('IMG_2041.HEIC', '', HEIC),
  makeFile('prejmenovana.jpg', 'image/jpeg', HEIC),
  makeFile('velka.jpg', 'image/jpeg', JPEG, 21 * MB),
  makeFile('bez_typu', '', JPEG),
  makeFile('poznamky.txt', 'text/plain', 'text'),
  new File([], 'prazdna.jpg', { type: 'image/jpeg' }),
  makeFile('stary_typ.jfif', 'image/pjpeg', JPEG),
  makeFile('poskozena.jpg', 'image/jpeg', 'ROZBITA'),
];
const GOOD = ['dobra.jpg', 'bez_typu', 'stary_typ.jfif'];

/** Every refused file of `mixedFiles` with the words that say why. */
const REFUSED: Array<[string, RegExp]> = [
  ['IMG_2041.HEIC', /Formát HEIC z iPhonu:.*IMG_2041\.HEIC.*prejmenovana\.jpg.*uložíte jako JPG/],
  ['velka.jpg', /Větší než 20 MB: velka\.jpg/],
  ['poznamky.txt', /Není to fotka JPG ani PNG: poznamky\.txt/],
  ['prazdna.jpg', /Prázdný soubor: prazdna\.jpg/],
  ['poskozena.jpg', /Poškozený soubor, obrázek nejde zobrazit: poskozena\.jpg/],
];

/** What a browser passes along with files dragged from the system. */
const dataTransfer = (files: File[]) => ({
  types: ['Files'], files, dropEffect: 'none', effectAllowed: 'all', getData: () => '', setData: () => {},
  items: files.map(file => ({ kind: 'file', type: file.type, getAsFile: () => file })),
});

/** Drop files on an element, as the browser does; returns whether the page took them. */
function drop(target: Element, files: File[]): boolean {
  const event = createEvent.drop(target, { dataTransfer: dataTransfer(files) });
  fireEvent(target, event);
  return event.defaultPrevented;
}
/** Choose files in the window behind the file input inside `zone`. */
const choose = (zone: Element, files: File[]) =>
  fireEvent.change(zone.querySelector('input[type=file]')!, { target: { files } });

const message = () => screen.findByTestId('photo-import-message');
const addPhotos = () => screen.getByTitle(cs.importControl.tooltip);
/** The empty sheet, or the first empty slot of a sheet with photos. */
const emptyPlace = () =>
  screen.getAllByText(cs.upload.clickOrDrop)[0].closest('[role=presentation]')!;
const occupiedSlot = () => screen.getAllByLabelText(cs.photo.toCandidates)[0];
const tray = () => screen.getByText(cs.candidates.addMore).closest('[role=presentation]')!;
const emptyTray = () => screen.getByText(cs.candidates.poolLabel).closest('[role=presentation]')!;

beforeEach(() => {
  storage = new OpfsLikeStorage();
  installBlobUrls(storage);
  resetCompetitionServiceCaches(competitionService);
  window.localStorage.clear();
  window.localStorage.setItem('app-locale', 'cz');
  markTourSeen();
  window.matchMedia ??= ((query: string) => ({
    matches: false, media: query, onchange: null, addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
  // jsdom has no decoder; like a browser's, this one refuses what is not a picture.
  vi.stubGlobal('createImageBitmap', async (blob: Blob) => {
    if ((await blob.text()).startsWith('ROZBITA')) throw new DOMException('The source image could not be decoded.', 'InvalidStateError');
    return { close: () => {} };
  });
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  openAllGates();
  cleanup();
  window.history.replaceState(null, '', '/');
  setBootDiscipline(null);
  delete (window as { electronAPI?: unknown }).electronAPI;
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Every good photo is in once, in order, and every other file is named with its reason. */
async function expectNothingVanished(place: 'set1' | 'tray', before: string[] = []) {
  const text = (await message()).textContent!.replace(/\s+/g, ' ');
  await waitFor(async () => { expect((await saved())[place]).toEqual([...before, ...GOOD]); });
  for (const [, reason] of REFUSED) expect(text).toMatch(reason);
  expect(text).toContain('Nepřidáno: 6');
  expect(text).toContain(place === 'set1' ? '3 na listu' : '3 mezi nezařazenými');
}

describe('UX-03 (2026-12-29): the web app names every file it does not take', () => {
  it.each([
    ['a drop on the empty sheet', {}, 'set1', (files: File[]) => drop(emptyPlace(), files)],
    ['a click on the empty sheet', {}, 'set1', (files: File[]) => choose(emptyPlace(), files)],
    ['a drop on an empty slot', { onSheet: 1 }, 'set1', (files: File[]) => drop(emptyPlace(), files)],
    ['a click on an empty slot', { onSheet: 1 }, 'set1', (files: File[]) => choose(emptyPlace(), files)],
    ['a drop on a photo', { onSheet: 1 }, 'set1', (files: File[]) => drop(occupiedSlot(), files)],
    ['a drop on an empty turning-point sheet', { mode: 'turningpoint' }, 'set1', (files: File[]) => drop(emptyPlace(), files)],
    ['a drop on "Add photos"', {}, 'tray', (files: File[]) => drop(addPhotos(), files)],
    ['a click on "Add photos"', {}, 'tray', (files: File[]) => choose(addPhotos(), files)],
    ['a drop on Candidates', { tray: 1 }, 'tray', (files: File[]) => drop(tray(), files)],
    ['"Add more" in Candidates', { tray: 1 }, 'tray', (files: File[]) => choose(tray(), files)],
    ['a drop on empty Candidates', { onSheet: 1 }, 'tray', (files: File[]) => drop(emptyTray(), files)],
    ['a drop anywhere else', {}, 'tray', (files: File[]) => expect(drop(document.body, files)).toBe(true)],
    ['Ctrl+V', {}, 'tray', (files: File[]) => fireEvent.paste(document.body, { clipboardData: dataTransfer(files) })],
  ] as const)('%s', async (_name, state, place, add) => {
    await openEditor(state);
    add(mixedFiles());
    const before = place === 'set1' ? 'onSheet' in state && ['s0.jpg'] : 'tray' in state && ['t0.jpg'];
    await expectNothingVanished(place, before || []);
  });

  it('a dropped file nobody can read does not take the others with it', async () => {
    await openEditor();
    const gone = makeFile('odpojena.jpg', 'image/jpeg', JPEG);
    gone.arrayBuffer = async () => { throw new DOMException('gone', 'NotFoundError'); };
    gone.slice = () => gone;
    drop(emptyPlace(), [gone, makeImageFile('ok.jpg')]);
    expect((await message()).textContent).toMatch(/Soubor nejde otevřít[^:]*: odpojena\.jpg/);
    await waitFor(async () => { expect((await saved()).set1).toEqual(['ok.jpg']); });
  });

  it('a long list is shortened with a count', async () => {
    await openEditor();
    drop(emptyPlace(), Array.from({ length: 30 }, (_, i) => makeFile(`IMG_${i}.HEIC`, '', HEIC)));
    const text = (await message()).textContent!;
    expect(text).toContain('Nepřidáno: 30');
    expect(text).toContain('IMG_4.HEIC a další (25)');
    expect(text).not.toContain('IMG_5.HEIC');
    expect(text).toContain('Žádná fotka nebyla přidána');
  });

  it('the message stays until it is closed, and a second import adds to it', async () => {
    await openEditor();
    drop(emptyPlace(), [makeFile('prvni.txt', '', 'text')]);
    expect((await message()).textContent).toContain('prvni.txt');
    drop(emptyPlace(), [makeFile('druha.txt', '', 'text'), makeImageFile('ok.jpg')]);
    await waitFor(async () => { expect((await message()).textContent).toContain('prvni.txt, druha.txt'); });
    expect((await message()).textContent).toContain('1 na listu');
    fireEvent.click(screen.getByLabelText(cs.common.close));
    expect(screen.queryByTestId('photo-import-message')).toBeNull();
  });

  it('says nothing when every photo went where it was dropped', async () => {
    await openEditor();
    drop(emptyPlace(), makeImageFiles('a', 3));
    await waitFor(async () => { expect((await saved()).set1).toHaveLength(3); });
    expect(screen.queryByTestId('photo-import-message')).toBeNull();
  });
});

describe('LPH-12 (2026-12-29): more photos than free places', () => {
  const twelve = () => makeImageFiles('a', 12);
  const names = (from: number, to: number) => twelve().slice(from, to).map(f => f.name);

  it.each([
    ['the empty sheet', {}, 9],
    ['the empty turning-point sheet', { mode: 'turningpoint' }, 9],
    ['an empty slot', { onSheet: 4 }, 5],
    ['the empty turning-point sheets of a rally', { mode: 'turningpoint', discipline: 'rally' }, 12],
  ] as const)('a drop on %s fills it and sends the rest to Candidates', async (_name, state, fits) => {
    await openEditor(state);
    drop(emptyPlace(), twelve());
    await waitFor(async () => {
      const { set1, set2, tray: waiting } = await saved();
      expect([...set1, ...set2].filter(name => name.startsWith('a'))).toEqual(names(0, fits));
      expect(waiting).toEqual(names(fits, 12));
    });
    if (fits === 12) return;
    const text = (await message()).textContent!;
    expect(text).toContain(`${fits} na listu, ${12 - fits} mezi nezařazenými`);
    // The last photo on the sheet is printed as FP, which is now a chance one.
    expect(text.includes('jako FP')).toBe('mode' in state);
  });

  it('dropping the same batch again puts nothing on the sheet twice', async () => {
    await openEditor({ onSheet: 1 });
    drop(emptyPlace(), twelve());
    await waitFor(async () => { expect((await saved()).tray).toHaveLength(4); });
    fireEvent.click(screen.getAllByLabelText(cs.photo.toCandidates)[0]);
    await waitFor(async () => { expect((await saved()).set1).toHaveLength(8); });
    drop(emptyPlace(), twelve());
    await waitFor(async () => { expect((await message()).textContent).toContain('Už v soutěži je: a0.jpg'); });
    const { set1, tray: waiting } = await saved();
    // And the one taken off the sheet, which waits in Candidates since 2026-12-31.
    expect([...set1, ...waiting].sort()).toEqual([...names(0, 12), 's0.jpg'].sort());
  });

  it('what fits goes to the sheet also between files that are refused', async () => {
    await openEditor({ onSheet: 7 });
    drop(emptyPlace(), mixedFiles());
    await waitFor(async () => {
      expect(await saved()).toMatchObject({ set1: expect.arrayContaining(['dobra.jpg', 'bez_typu']), tray: ['stary_typ.jfif'] });
    });
    expect((await message()).textContent).toContain('2 na listu, 1 mezi nezařazenými');
  });
});

describe('LPH-N10 (2026-12-29): the Windows app', () => {
  let folder: string;
  let main: Awaited<ReturnType<typeof startMainProcess>>;

  beforeEach(async () => {
    folder = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-files-'));
    main = await startMainProcess({ userData: path.join(folder, 'data'), resourcesPath: folder });
    const { openPhotos, readPhotoFile, readClipboardPhotos, competitions } = main.bridge();
    window.electronAPI = { openPhotos, readPhotoFile, readClipboardPhotos, competitions } as typeof window.electronAPI;
  });

  /** Put the files on disk; `size` is reached without writing the bytes. */
  const onDisk = async (files: File[]) => Promise.all(files.map(async (file) => {
    const target = path.join(folder, file.name);
    fs.writeFileSync(target, new Uint8Array(await file.arrayBuffer()));
    if (file.size > MB) fs.truncateSync(target, file.size);
    return target;
  }));

  it.each([
    ['the empty sheet', {}, 'set1', () => fireEvent.click(emptyPlace())],
    ['an empty slot', { onSheet: 1 }, 'set1', () => fireEvent.click(emptyPlace())],
    ['"Add photos"', {}, 'tray', () => fireEvent.click(addPhotos())],
    ['"Add more" in Candidates', { tray: 1 }, 'tray', () => fireEvent.click(screen.getByText(cs.candidates.addMore))],
    ['Ctrl+V', {}, 'tray', () => fireEvent.paste(document.body, { clipboardData: { items: [] } })],
  ] as const)('%s names every file it does not take', async (_name, state, place, add) => {
    const filePaths = await onDisk(mixedFiles());
    main.user.pickFile = async () => ({ canceled: false, filePaths });
    main.copyFiles(filePaths);
    await openEditor(state);
    add();
    const before = place === 'set1' ? 'onSheet' in state && ['s0.jpg'] : 'tray' in state && ['t0.jpg'];
    await expectNothingVanished(place, before || []);
  });

  it('the native window does not cut the selection to the free places', async () => {
    const filePaths = await onDisk(makeImageFiles('a', 12));
    main.user.pickFile = async () => ({ canceled: false, filePaths });
    await openEditor({ onSheet: 2 });
    fireEvent.click(emptyPlace());
    await waitFor(async () => {
      const { set1, tray: waiting } = await saved();
      expect(set1).toHaveLength(9);
      expect(waiting).toEqual(['a7.jpg', 'a8.jpg', 'a9.jpg', 'a10.jpg', 'a11.jpg']);
    });
    expect((await message()).textContent).toContain('7 na listu, 5 mezi nezařazenými');
  });
});
