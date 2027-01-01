/**
 * Selecting several photos and what can be done with them at once, in the whole editor
 * (2026-12-31). Also the two reasons why a photo cannot go to the other kind of sheets,
 * which one message used to mix up.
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
import { setBootDiscipline } from '../utils/parseDiscipline';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';
import { OpfsLikeStorage, installBlobUrls, makeImageFile, openAllGates } from './support/opfsLikeStorage';

let storage: OpfsLikeStorage;
vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
// jsdom cannot draw.
vi.mock('../components/PhotoEditorApi', () => ({ PhotoEditorApi: ({ photo }: { photo: ApiPhoto }) => <i>{photo.id}</i> }));

// Mounting the whole app takes seconds on a busy machine.
vi.setConfig({ testTimeout: 120_000 });
configure({ asyncUtilTimeout: 15_000 });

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
});
afterEach(() => {
  openAllGates();
  cleanup();
  window.history.replaceState(null, '', '/');
  setBootDiscipline(null);
  vi.restoreAllMocks();
});

const photos = (ids: string) => ids.split(' ').filter(Boolean).map((id): ApiPhoto =>
  ({ id, sessionId: 's', url: '', filename: `${id}.jpg`, label: '', canvasState: makeCanvasState() }));
const sheets = (set1 = '', set2 = '') => ({ set1: { title: '', photos: photos(set1) }, set2: { title: '', photos: photos(set2) } });
let competition: string;

/** The editor with these photos (ids divided by spaces) on the track sheets and unplaced. */
async function open(set1: string, set2: string, tray: string, turning = sheets()) {
  const track = sheets(set1, set2);
  ({ id: competition } = await competitionService.createCompetition('Závod', {
    id: 's', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    mode: 'track', competition_name: 'Závod', sets: track, setsTrack: track, setsTurning: turning, candidates: { photos: photos(tray) },
  }));
  const dir = await storage.getDirectoryHandle({ path: `/competitions/${competition}` } as DirectoryHandle, 'photos', { create: true });
  for (const { id } of [track, turning].flatMap(s => [...s.set1.photos, ...s.set2.photos]).concat(photos(tray))) {
    if (!storage.hasPhoto(dir.path, id)) await storage.savePhotoFile(dir, id, makeImageFile(`${id}.jpg`));
  }
  window.history.replaceState(null, '', `/?discipline=rally&competitionId=${competition}`);
  render(<I18nProvider><AspectRatioProvider><LabelingProvider><LayoutModeProvider><AppApi /></LayoutModeProvider></LabelingProvider></AspectRatioProvider></I18nProvider>);
  await screen.findByTestId('tools-row');
}

const tile = (id: string) => document.querySelector<HTMLElement>(`[data-photo-tile="${id}"], [data-tray-photo="${id}"]`)!;
const bar = () => screen.queryByTestId('selection-bar');
const tool = (name: string) => within(bar()!).getByRole('button', { name });
/** Stored ids: sheet 1, sheet 2, unplaced. */
const stored = async () => {
  const { sets, candidates } = (await storage.readJSON<ApiPhotoSession>({ path: `/competitions/${competition}` } as DirectoryHandle, 'session.json'))!;
  return [sets.set1.photos, sets.set2.photos, candidates?.photos ?? []].map(list => list.map(p => p.id).join(' '));
};
const expectStored = (...expected: string[]) => waitFor(async () => expect(await stored()).toEqual(expected));
const undo = () => act(async () => { fireEvent.keyDown(document.body, { key: 'z', ctrlKey: true }); });

describe('selecting photos on the sheets and among the unplaced ones', () => {
  it('Ctrl+click and Shift+click select, one tool moves them all and one undo returns them all', async () => {
    await open('a b c d', 'e', 't u');
    fireEvent.click(tile('b'), { ctrlKey: true });
    fireEvent.click(tile('d'), { shiftKey: true });
    fireEvent.click(tile('t'), { metaKey: true });
    expect(bar()).toHaveTextContent('Vybrané 4 fotky');
    expect(tile('c')).toHaveAttribute('aria-pressed', 'true');
    // Photos on the sheets are only taken off, so a mixed selection has no "Delete".
    expect(tool(cs.selection.delete)).toBeDisabled();
    expect(tool(cs.selection.swap)).toBeDisabled();

    fireEvent.click(tool(cs.sets.set2));
    await expectStored('a', 'e b c d t', 'u');
    expect(bar()).toBeNull();
    expect(await screen.findByTestId('undo-message')).toHaveTextContent('List 2: přibyly 4 fotky.');
    await undo();
    await expectStored('a b c d', 'e', 't u');
  });

  it('without keys: "Vybrat", then a tap selects, and Escape ends it', async () => {
    await open('a b', '', 't u v');
    fireEvent.click(screen.getByRole('button', { name: cs.selection.start }));
    expect(bar()).toHaveTextContent(cs.selection.none);
    fireEvent.click(tile('t'));
    fireEvent.click(tile('v'));
    // The small buttons of the photos are out of the way of a finger meanwhile.
    expect(within(tile('t').parentElement!).queryByRole('button', { name: cs.candidates.delete })).toBeNull();
    fireEvent.click(tool(cs.selection.delete));
    await expectStored('a b', '', 'u');
    await undo();
    await expectStored('a b', '', 't u v');

    fireEvent.click(tile('a'), { ctrlKey: true });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(bar()).toBeNull());
    fireEvent.click(tile('a'));
    expect(await screen.findByRole('dialog')).toBeInTheDocument();
  });

  it('two photos are swapped by the keyboard alone, and the focus comes back to them', async () => {
    await open('a b c', 'd', '');
    tile('a').focus();
    fireEvent.keyDown(tile('a'), { key: ' ', ctrlKey: true });
    tile('d').focus();
    fireEvent.keyDown(tile('d'), { key: ' ' });
    fireEvent.keyDown(tile('d'), { key: 'Enter' });
    expect(document.activeElement?.closest('[role="toolbar"]')).toBe(bar());
    tool(cs.selection.swap).focus();
    fireEvent.click(tool(cs.selection.swap));
    await expectStored('d b c', 'a', '');
    await waitFor(() => expect(document.activeElement).toBe(tile('a')));
  });

  it('Delete on one of the selected photos takes all of them off the sheets, and deletes no unplaced one', async () => {
    await open('a b c', '', 't');
    for (const id of ['a', 'c', 't']) fireEvent.click(tile(id), { ctrlKey: true });
    fireEvent.keyDown(tile('c'), { key: 'Delete' });
    await waitFor(async () => expect((await stored())[0]).toBe('b'));
    expect((await stored())[2].split(' ').sort()).toEqual(['a', 'c', 't']);
  });

  it('those that do not fit stay selected, so they can go elsewhere at once', async () => {
    await open('1 2 3 4 5 6 7 8', '', 't u v');
    for (const id of ['t', 'u', 'v']) fireEvent.click(tile(id), { ctrlKey: true });
    fireEvent.click(tool(cs.sets.set1));
    await waitFor(() => expect(bar()).toHaveTextContent('Vybrané 2 fotky'));
    expect(await screen.findByTestId('undo-message')).toHaveTextContent('2 se nevešly a zůstaly, kde byly.');
    fireEvent.click(tool(cs.sets.set1));
    expect(await screen.findByTestId('sheet-full')).toHaveTextContent('List 1: není tu volné místo, 2 fotky zůstaly, kde byly.');
    fireEvent.click(tool(cs.sets.set2));
    await expectStored('1 2 3 4 5 6 7 8 t', 'u v', '');
  });
});

/** Press a button as the keyboard does: it has the focus first. */
const press = (button: HTMLElement) => {
  button.focus();
  fireEvent.click(button);
};
const focused = (id: string) => waitFor(() => expect(document.activeElement).toBe(tile(id)));
/** One of the small buttons under an unplaced photo. */
const under = (id: string, name: string) => within(tile(id).parentElement!).getByRole('button', { name });

describe('the keyboard goes on near the photo (2027-01-01: the focus fell to the top of the page)', () => {
  it('after the selecting was ended, by the button and by Escape', async () => {
    await open('a b', '', 't u');
    fireEvent.click(tile('b'), { ctrlKey: true });
    press(within(bar()!).getAllByRole('button', { name: cs.selection.end })[0]);
    await focused('b');

    fireEvent.click(tile('u'), { ctrlKey: true });
    tool(cs.selection.toTurning).focus();
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await focused('u');

    // Nothing was selected: back to where it began.
    press(screen.getByRole('button', { name: cs.selection.start }));
    press(within(bar()!).getAllByRole('button', { name: cs.selection.end })[0]);
    await waitFor(() => expect(document.activeElement?.closest('[data-tour="tray"]')).not.toBeNull());
  });

  it('after an unplaced photo was deleted, or sent away by its button', async () => {
    await open('a', '', 't u v w x');
    tile('u').focus();
    fireEvent.keyDown(tile('u'), { key: 'Delete' });
    await focused('v');
    expect(screen.getByTestId('undo-message')).toHaveTextContent('Fotka je smazaná.');
    press(under('v', cs.candidates.sendToTP));
    await focused('w');
    press(under('x', cs.candidates.delete));
    await focused('w');
    press(under('w', cs.candidates.sendToSet1));
    await focused('t');
    // The last one: there is no photo any more, but the place they were in is.
    fireEvent.keyDown(tile('t'), { key: 'Delete' });
    await waitFor(() => expect(document.activeElement?.closest('[data-tour="tray"]')).not.toBeNull());
  });

  it('takes the focus from nobody who did not have it', async () => {
    await open('a', '', 't u');
    fireEvent.click(under('t', cs.candidates.delete));
    await expectStored('a', '', 'u');
    await act(() => new Promise(done => setTimeout(done, 700)));
    expect(document.activeElement).toBe(document.body);
  });
});

describe('several photos to the other kind, not all of which fit (2027-01-01)', () => {
  it('those without a place stay selected', async () => {
    await open('a b', '', 't', sheets('1 2 3 4 5 6 7 8 9 10', 'k l m n o p q r s'));
    for (const id of ['a', 'b', 't']) fireEvent.click(tile(id), { ctrlKey: true });
    fireEvent.click(tool(cs.selection.toTurning));
    await waitFor(() => expect(bar()).toHaveTextContent('Vybrané 2 fotky'));
    expect(['b', 't'].map(id => tile(id).getAttribute('aria-pressed'))).toEqual(['true', 'true']);
    await expectStored('b', '', 't');
  });
});

describe('a photo that cannot go to the turning points (2026-12-31: one message for both reasons)', () => {
  const send = () => fireEvent.click(within(tile('t').parentElement!).getByRole('button', { name: cs.candidates.sendToTP }));
  it.each([
    ['already there', 't', 'already', cs.candidates.otherKindAlready.turningpoint.one],
    ['no free place', '1 2 3 4 5 6 7 8 9 10', 'full', cs.candidates.otherKindFull.turningpoint.one],
  ])('%s', async (_name, first, why, text) => {
    await open('a', '', 't', sheets(first, why === 'full' ? 'k l m n o p q r s v' : ''));
    send();
    const message = await screen.findByTestId('sheet-full');
    expect(message).toHaveAttribute('data-why', why);
    expect(message).toHaveTextContent(text);
    await expectStored('a', '', 't');
  });
});
