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
import cs from '../locales/cs.json';
import { markTourSeen } from '../onboarding/photoHelperTour';
import { competitionService } from '../services/competitionService';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import type { CompetitionsIndex } from '../types/competition';
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';
import { clickPdf, exportAnyway, goBackToFix, pdfButton, pdfQuestion } from './support/pdfExport';
import { DRAG_PAYLOAD_MIME, serializeDragPayload } from '../utils/dragPayload';
import { OpfsLikeStorage, installBlobUrls, makeImageFile, openAllGates } from './support/opfsLikeStorage';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
const { generatePDF, generateJointPDF } = vi.hoisted(() => ({ generatePDF: vi.fn(), generateJointPDF: vi.fn() }));
vi.mock('../utils/pdfGenerator', () => ({ generatePDF, generateJointPDF }));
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
  generateJointPDF.mockReset();
  generateJointPDF.mockResolvedValue('fotky-trati-a-otocne-body-pohar.pdf');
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
    fireEvent.click(screen.getAllByTestId('edit-value')[0]);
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

describe('undo in and behind a dialog (review of 2026-12-31)', () => {
  const pressUndo = () => fireEvent.keyDown(document.activeElement ?? document.body, { key: 'z', ctrlKey: true });

  it('with a photo open the message is in the dialog, and one from the page is not carried there', async () => {
    await open({ track: sheets(photos('p', 3)) });
    fireEvent.click(screen.getAllByRole('button', { name: cs.photo.toCandidates })[2]);
    expect(await screen.findByTestId('undo-message')).toBeInTheDocument();
    await openPhoto(0);
    expect(screen.queryByTestId('undo-message')).toBeNull();

    fireEvent.keyDown(slider(-100, 100), { key: 'ArrowRight' });
    await waitFor(() => expect(screen.getAllByTestId('canvas')[0]).toHaveAttribute('data-brightness', '1'));
    pressUndo();
    // Behind the dialog the page is hidden from a screen reader, and the message lay over its controls.
    const message = await within(screen.getByRole('dialog')).findByTestId('undo-message');
    expect(message.closest('[aria-hidden="true"]')).toBeNull();
    expect(screen.getAllByTestId('undo-message')).toHaveLength(1);
    expect(slider(-100, 100)).toHaveValue('0');
  });

  it('Ctrl+Z does nothing behind the question before "delete all", and works again after it', async () => {
    await open({ track: sheets(photos('p', 2)), tray: photos('t', 2) });
    fireEvent.click(screen.getAllByRole('button', { name: cs.photo.toCandidates })[0]);
    await waitFor(() => expect(screen.getAllByTestId(/^candidate-thumb-/)).toHaveLength(3));
    fireEvent.click(screen.getByRole('button', { name: cs.candidates.deleteAll.button }));
    const question = await screen.findByRole('dialog');
    pressUndo();
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 400)); });
    expect(screen.getAllByTestId(/^candidate-thumb-/)).toHaveLength(3);
    fireEvent.click(within(question).getByRole('button', { name: cs.common.cancel }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    pressUndo();
    await waitFor(() => expect(screen.getAllByTestId(/^candidate-thumb-/)).toHaveLength(2));
  });
});

describe('3, 8, 19. the photo dialog (2026-12-31)', () => {
  const dialog = () => screen.getByRole('dialog');

  it('says which photo it is, and has the help and the close button next to each other', async () => {
    await open({ track: sheets(photos('p', 5)) });
    await openPhoto(3);
    expect(dialog()).toHaveAccessibleName('Fotografie D, 4 z 5');
    expect(within(dialog()).getByText('p3.jpg')).toBeInTheDocument();
    const [help, close] = within(within(dialog()).getByRole('banner')).getAllByRole('button');
    expect(help).toHaveAccessibleName(cs.tour.help.button);
    fireEvent.click(within(dialog()).getByRole('button', { name: cs.modal.nextPhoto }));
    expect(dialog()).toHaveAccessibleName('Fotografie E, 5 z 5');
    expect(within(dialog()).getByRole('button', { name: cs.modal.nextPhoto })).toBeDisabled();
    fireEvent.click(close);
    await waitFor(() => expect(screen.queryByTestId('dialog-photo')).toBeNull());
  });

  it.each([[1, 'fotce'], [3, 'fotkách'], [6, 'fotkách']])('"use on all" says on how many photos: %i', async (count, word) => {
    const dir = await open({ track: sheets(photos('p', count)), tray: photos('t', 2) });
    await openPhoto(0);
    fireEvent.change(slider(-100, 100), { target: { value: '40' } });
    fireEvent.click(within(dialog()).getAllByRole('button', { name: cs.controls.applyToAll })[0]);
    await waitFor(() => expect(within(dialog()).getByRole('status')).toHaveTextContent(`Jas +40: nastaveno na ${count} ${word} na listech`));
    await waitFor(async () => {
      const { sets, candidates } = await onDisk(dir);
      expect(sets.set1.photos.map(p => p.canvasState.brightness)).toEqual(Array(count).fill(40));
      expect(candidates!.photos.map(p => p.canvasState.brightness)).toEqual([0, 0]);
    });
  });

  it('counts photos, not the cells kept free for a missing one', async () => {
    const none = photo('none', { isPlaceholder: true, filename: '' });
    await open({ mode: 'turningpoint', discipline: 'precision', turning: sheets([photo('p0'), none, photo('p1')]) });
    await openPhoto(0);
    fireEvent.click(within(dialog()).getByRole('button', { name: cs.controls.syncLabelToAll }));
    await waitFor(() => expect(within(dialog()).getByRole('status')).toHaveTextContent('Pozice popisku: nastaveno na 2 fotkách na listech'));
  });

  it('"Obnovit tuto fotku" takes back the edits of this photo only', async () => {
    const edited = { canvasState: makeCanvasState({ brightness: 30, scale: 1.5 }) };
    const dir = await open({ track: sheets([photo('p0', edited), photo('p1', edited)]) });
    await openPhoto(0);
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Obnovit tuto fotku' }));
    await waitFor(async () => expect((await onDisk(dir)).sets.set1.photos.map(p => [p.canvasState.brightness, p.canvasState.scale])).toEqual([[0, 1], [30, 1.5]]));
  });
});

/** `id:label` of everything the last PDF was asked to print. */
const printed = () => generatePDF.mock.calls.at(-1)!.slice(0, 2)
  .flatMap(set => (set as Sets['set1']).photos.map(p => `${p.id}:${p.label}`));
const pdfMade = (times = 1) => waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(times));

describe('4. one question before the PDF, one message after it (2026-12-31)', () => {
  it('says together what is unplaced, which cells are free and that a title says TPX', async () => {
    await open({ track: sheets(photos('a', 5), photos('b', 9), ['SP - TPX', 'TPX - FP']), tray: photos('t', 2) });
    clickPdf();
    const dialog = await pdfQuestion(
      'Mezi nezařazenými zůstaly 2 fotky, v PDF nebudou', 't0.jpg', 't1.jpg',
      'List 1 má 4 prázdná místa, i když List 2 už má fotky',
      'V názvu listu zůstalo TPX, tak se i vytiskne', 'List 1: SP - TPX', 'List 2: TPX - FP',
    );
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(generatePDF).not.toHaveBeenCalled();
    // Enter must not print it.
    expect(within(dialog).getByRole('button', { name: cs.pdfCheck.fix })).toHaveFocus();
    await goBackToFix();
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('agreed to once, the same is not asked again, but a change is', async () => {
    await open({ track: sheets(photos('a', 2)), tray: photos('t', 1) });
    clickPdf();
    await exportAnyway();
    await pdfMade();
    await screen.findByTestId('pdf-finished');
    clickPdf();
    await pdfMade(2);
    // One more photo goes back to Candidates.
    const payload = serializeDragPayload({ kind: 'slot', setKey: 'set1', photoId: 'a1', index: 1 });
    fireEvent.drop(screen.getByTestId('tray-drop'), {
      dataTransfer: { types: [DRAG_PAYLOAD_MIME], getData: () => payload, files: [], items: [] },
    });
    await screen.findByTestId('candidate-thumb-a1');
    await waitFor(() => expect(pdfButton()).toBeEnabled());
    clickPdf();
    await pdfQuestion('a1.jpg');
    expect(generatePDF).toHaveBeenCalledTimes(2);
  });

  it.each<[string, Stored]>([
    ['a full first sheet and a used second one', { track: sheets(photos('a', 9), photos('b', 2)) }],
    ['free cells after the last photo', { track: sheets(photos('a', 4)) }],
    ['a photo marked as rejected', { track: sheets(photos('a', 1)), tray: [photo('t0', { flag: 'reject' })] }],
    ['TPX on a sheet that is not printed', { track: sheets(photos('a', 1), [], ['SP - TP5', 'TPX - FP']) }],
    ['what precision keeps on a second sheet', { discipline: 'precision', track: sheets(photos('a', 1), [], ['SP - FP', 'TPX - FP']) }],
  ])('does not ask about %s', async (_name, stored) => {
    await open(stored);
    clickPdf();
    await pdfMade();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('says that the PDF is ready and its name, and offers to delete nothing', async () => {
    await open({ track: sheets(photos('a', 2)), tray: photos('t', 3) });
    clickPdf();
    await exportAnyway();
    expect(await screen.findByTestId('pdf-finished')).toHaveTextContent('PDF je hotové: fotky-trati-pohar.pdf');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText(/Smazat nepoužité/)).toBeNull();
    fireEvent.click(within(screen.getByTestId('pdf-finished')).getByRole('button', { name: cs.common.close }));
    expect(screen.queryByTestId('pdf-finished')).toBeNull();
  });

  it('says nothing when the user closed the window for saving', async () => {
    generatePDF.mockResolvedValue(null);
    await open({ track: sheets(photos('a', 2)) });
    clickPdf();
    await pdfMade();
    await waitFor(() => expect(pdfButton()).toBeEnabled());
    expect(screen.queryByTestId('pdf-finished')).toBeNull();
  });
});

describe('13. the button says what it prints, and the other half is offered (2026-12-31)', () => {
  it('offers everything and each kind with its number of sheets, and shows a kind before it prints it', async () => {
    const dir = await open({ track: sheets(photos('a', 9), photos('b', 1)), turning: sheets(photos('o', 3), [], ['', '']) });
    fireEvent.click(pdfButton());
    expect(screen.getAllByRole('menuitem').map(item => item.textContent)).toEqual([
      `PDF: vše (3 listy)${cs.pdf.allOrder}`, 'PDF: fotky trati (2 listy)', 'PDF: otočné body (1 list)',
    ]);
    fireEvent.click(screen.getByTestId('pdf-choice-track'));
    expect(await screen.findByTestId('pdf-finished')).toHaveTextContent(cs.pdf.onlyThisKind.track);

    clickPdf('turningpoint');
    await pdfMade(2);
    expect(printed()).toEqual(['o0:SP', 'o1:TP1', 'o2:FP']);
    expect(generatePDF.mock.calls[1][7]).toBe('turningpoint');
    expect((await onDisk(dir)).mode).toBe('turningpoint');
  });

  it('prints at once without photos of the other kind, and counts one sheet for precision', async () => {
    await open({ discipline: 'precision', track: sheets(photos('a', 2), photos('b', 2), ['SP - FP', '']) });
    expect(pdfButton()).toHaveTextContent(/^PDF: fotky trati \(1 list\)$/);
    fireEvent.click(pdfButton());
    expect(screen.queryByRole('menu')).toBeNull();
    // Precision has one sheet; what was on the second one waits in the tray, so it asks.
    await exportAnyway();
    await pdfMade();
  });

  it('with photos of the other kind only, it prints those', async () => {
    await open({ turning: sheets(photos('o', 1)) });
    expect(pdfButton()).toHaveTextContent(/^PDF: otočné body \(1 list\)$/);
    fireEvent.click(pdfButton());
    await pdfMade();
    expect(generatePDF.mock.calls[0][7]).toBe('turningpoint');
  });

  it('with nothing on the sheets it says why it does not work', async () => {
    await open({ tray: photos('t', 1) });
    expect(pdfButton()).toBeDisabled();
    expect(screen.getByText(cs.pdf.noPhotos)).toBeInTheDocument();
  });
});

describe('one PDF with both kinds (2026-12-31)', () => {
  /** Kind, printed photos with labels and whether each has a picture, for every part of the last joint PDF. */
  const jointParts = () => (generateJointPDF.mock.calls.at(-1)![0] as Array<{ mode: string; onScreen: boolean } & Sets>)
    .map(({ mode, onScreen, set1, set2 }) => ({
      mode, onScreen, printed: [set1, set2].map(set => set.photos.map(p => `${p.id}:${p.label}`)), pictures: [...set1.photos, ...set2.photos].every(p => p.url),
    }));

  it('has the track sheets first, and each photo the label and picture it has in the PDF of its kind', async () => {
    const dir = await open({ mode: 'turningpoint', track: sheets(photos('a', 9), photos('b', 1)), turning: sheets(photos('o', 3), [], ['', '']) });
    clickPdf('all');
    const message = await screen.findByTestId('pdf-finished');
    expect(message).toHaveTextContent('PDF je hotové: fotky-trati-a-otocne-body-pohar.pdf');
    expect(message).not.toHaveTextContent(cs.pdf.onlyThisKind.track);
    expect(jointParts()).toEqual([
      { mode: 'track', onScreen: false, pictures: true, printed: [['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].map((l, i) => `a${i}:${l}`), ['b0:J']] },
      { mode: 'turningpoint', onScreen: true, pictures: true, printed: [['o0:SP', 'o1:TP1', 'o2:FP'], []] },
    ]);
    // The screen stays where the user was.
    expect((await onDisk(dir)).mode).toBe('turningpoint');
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('asks about both kinds at once, says which is which, and goes to the sheets with the problem', async () => {
    const dir = await open({
      track: sheets(photos('a', 9), photos('b', 1)),
      turning: sheets(photos('o', 3), photos('q', 2), ['', '']), tray: photos('t', 1),
    });
    clickPdf('all');
    await pdfQuestion(cs.mode.turningpoint.name, 'Mezi nezařazenými zůstala 1 fotka, v PDF nebude');
    expect(screen.getAllByRole('dialog')).toHaveLength(1);
    expect(screen.getByTestId('pdf-check-turningpoint')).toHaveTextContent('má 7 prázdných míst');
    expect(screen.queryByTestId('pdf-check-track')).toBeNull();
    // The photo is missing in both parts and is listed once, before the groups: it belongs to neither.
    expect(screen.getAllByText('t0.jpg', { selector: 'li' })).toHaveLength(1);
    expect(screen.getByText('t0.jpg', { selector: 'li' }).compareDocumentPosition(screen.getByTestId('pdf-check-turningpoint')))
      .toBe(Node.DOCUMENT_POSITION_FOLLOWING);
    await goBackToFix();
    await waitFor(async () => expect((await onDisk(dir)).mode).toBe('turningpoint'));

    clickPdf('all');
    await exportAnyway();
    await waitFor(() => expect(generateJointPDF).toHaveBeenCalledTimes(1));
    // Agreed to for both kinds, so neither PDF asks about it again.
    await screen.findByTestId('pdf-finished');
    clickPdf('track');
    await pdfMade();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('calls nothing finished when the second half fails, and names the photo and its kind (2027-01-01: only a number)', async () => {
    generateJointPDF.mockRejectedValue(Object.assign(new Error('failed'), { renderFailures: [{ photoId: 'o0' }] }));
    await open({ track: sheets(photos('a', 1)), turning: sheets(photos('o', 1), [], ['', '']) });
    vi.spyOn(console, 'error').mockImplementation(() => {});
    clickPdf('all');
    await screen.findByText(/smazána: o0\.jpg \(otočné body\)\. Naimportujte/);
    expect(screen.queryByTestId('pdf-finished')).toBeNull();
    await waitFor(() => expect(pdfButton()).toBeEnabled());
  });
});

describe('undo covers what is done in the dialog (2026-12-31)', () => {
  const dialog = () => screen.getByRole('dialog');
  const brightnessOnDisk = async (dir: DirectoryHandle) => (await onDisk(dir)).sets.set1.photos.map(p => p.canvasState.brightness);
  const cornersOnDisk = async (dir: DirectoryHandle) => (await onDisk(dir)).sets.set1.photos.map(p => p.canvasState.labelPosition);
  const undoByKey = () => fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
  /** The button in the message. Not by its role: that search takes seconds on a busy machine, and the message leaves after 8. */
  const undoButton = () => document.querySelector<HTMLButtonElement>('[role="dialog"] [role="status"] button');
  const undoOffered = () => waitFor(() => { expect(undoButton()).toHaveTextContent(cs.undo.undo); return undoButton()!; });
  const applyBrightnessToAll = () =>
    fireEvent.click(within(dialog()).getAllByRole('button', { name: cs.controls.applyToAll })[0]);

  it('"use on all" is taken back by the button in its message, and the own value of the photo stays', async () => {
    const own = [10, 20, 30].map((brightness, i) => photo(`p${i}`, { canvasState: makeCanvasState({ brightness }) }));
    const dir = await open({ track: sheets(own) });
    await openPhoto(0);
    fireEvent.change(slider(-100, 100), { target: { value: '40' } });
    applyBrightnessToAll();
    await waitFor(async () => expect(await brightnessOnDisk(dir)).toEqual([40, 40, 40]));
    const button = await undoOffered();
    // One message, not two on top of each other.
    expect(screen.queryByTestId('undo-message')).toBeNull();

    fireEvent.click(button);
    await waitFor(async () => expect(await brightnessOnDisk(dir)).toEqual([40, 20, 30]));
    expect(screen.getByTestId('dialog-photo')).toHaveAttribute('data-brightness', '40');
    // "Set on 3 photos" is not true any more; what is, is that it was taken back.
    expect(within(dialog()).getByRole('status')).not.toHaveTextContent('nastaveno');
    expect(undoButton()).toHaveTextContent(cs.undo.redo);

    // One move of the slider is one step before it.
    undoByKey();
    await waitFor(async () => expect(await brightnessOnDisk(dir)).toEqual([10, 20, 30]));
    expect(screen.getByTestId('dialog-photo')).toHaveAttribute('data-brightness', '10');
  });

  it('the same corner on all is taken back by the keyboard', async () => {
    const corners = (['top-left', 'bottom-right', 'top-right'] as const)
      .map((labelPosition, i) => photo(`p${i}`, { canvasState: makeCanvasState({ labelPosition }) }));
    const dir = await open({ track: sheets(corners) });
    await openPhoto(0);
    fireEvent.click(within(dialog()).getByRole('button', { name: cs.controls.syncLabelToAll }));
    await waitFor(async () => expect(await cornersOnDisk(dir)).toEqual(['top-left', 'top-left', 'top-left']));
    await undoOffered();
    undoByKey();
    await waitFor(async () => expect(await cornersOnDisk(dir)).toEqual(['top-left', 'bottom-right', 'top-right']));
    await waitFor(() => expect(undoButton()).toHaveTextContent(cs.undo.redo));
  });

  it('a second "use on all" that changes nothing offers no undo, it would take back the first one', async () => {
    const dir = await open({ track: sheets(photos('p', 2)) });
    await openPhoto(0);
    fireEvent.change(slider(-100, 100), { target: { value: '40' } });
    applyBrightnessToAll();
    await undoOffered();
    applyBrightnessToAll();
    await waitFor(() => expect(undoButton()).toBeNull());
    expect(within(dialog()).getByRole('status')).toHaveTextContent('nastaveno na 2 fotkách');
    expect(await brightnessOnDisk(dir)).toEqual([40, 40]);
  });

  it('"Obnovit tuto fotku" is one step, also right after a slider', async () => {
    const dir = await open({ track: sheets([photo('p0'), photo('p1')]) });
    await openPhoto(0);
    fireEvent.change(slider(-100, 100), { target: { value: '40' } });
    await waitFor(async () => expect(await brightnessOnDisk(dir)).toEqual([40, 0]));
    fireEvent.click(within(dialog()).getByRole('button', { name: cs.controls.resetPhoto }));
    await waitFor(async () => expect(await brightnessOnDisk(dir)).toEqual([0, 0]));
    // As one step with the slider, the undo led from 0 to 0 and the 40 was lost.
    undoByKey();
    await waitFor(async () => expect(await brightnessOnDisk(dir)).toEqual([40, 0]));
    undoByKey();
    await waitFor(async () => expect(await brightnessOnDisk(dir)).toEqual([0, 0]));
  });

  it('closed right after it, the sheets do not repeat what the dialog has said', async () => {
    await open({ track: sheets(photos('p', 2)) });
    await openPhoto(0);
    fireEvent.change(slider(-100, 100), { target: { value: '40' } });
    applyBrightnessToAll();
    await undoOffered();
    fireEvent.click(within(dialog()).getByRole('button', { name: cs.controls.closeEditor }));
    await waitFor(() => expect(screen.queryByTestId('dialog-photo')).toBeNull());
    expect(screen.queryByTestId('undo-message')).toBeNull();
    // The undo itself is still there, in the bar.
    expect(await screen.findByRole('button', { name: /^Zpět: / })).toBeEnabled();
  });
});

describe('an undo that brings a problem back makes the PDF ask again (2026-12-31)', () => {
  it('after the photo in Candidates was placed and taken back', async () => {
    await open({ track: sheets(photos('a', 2)), tray: [photo('t0')] });
    clickPdf();
    await exportAnyway();
    await pdfMade();
    await screen.findByTestId('pdf-finished');

    fireEvent.click(screen.getByRole('button', { name: cs.candidates.sendToSet1 }));
    await waitFor(() => expect(screen.queryByTestId('candidate-thumb-t0')).toBeNull());
    fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true });
    await screen.findByTestId('candidate-thumb-t0');

    clickPdf();
    await pdfQuestion('t0.jpg');
    expect(generatePDF).toHaveBeenCalledTimes(1);
  });
});

describe('"Smazat všechny" in Candidates (2026-12-31)', () => {
  const button = () => screen.queryByRole('button', { name: cs.candidates.deleteAll.button });
  const trayOnDisk = async (dir: DirectoryHandle) => (await onDisk(dir)).candidates!.photos.map(p => p.id);

  it('asks once with the count, deletes, and can be undone', async () => {
    const dir = await open({ track: sheets(photos('a', 1)), tray: photos('t', 3) });
    fireEvent.click(button()!);
    const question = await screen.findByRole('dialog', { name: 'Smazat 3 nezařazené fotky?' });
    // Enter must not delete.
    expect(within(question).getByRole('button', { name: cs.common.cancel })).toHaveFocus();
    fireEvent.click(within(question).getByRole('button', { name: cs.common.cancel }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await trayOnDisk(dir)).toEqual(['t0', 't1', 't2']);

    fireEvent.click(button()!);
    fireEvent.click(await screen.findByRole('button', { name: 'Smazat 3 fotky' }));
    await waitFor(async () => expect(await trayOnDisk(dir)).toEqual([]));
    await waitFor(() => expect(button()).toBeNull());
    expect((await onDisk(dir)).sets.set1.photos.map(p => p.id)).toEqual(['a0']);

    const message = await screen.findByTestId('undo-message');
    expect(message).toHaveTextContent('3 nepoužité fotky jsou smazané.');
    fireEvent.click(within(message).getByRole('button', { name: cs.undo.undo }));
    await waitFor(async () => expect(await trayOnDisk(dir)).toEqual(['t0', 't1', 't2']));
    expect(button()).toBeInTheDocument();
  });
});
