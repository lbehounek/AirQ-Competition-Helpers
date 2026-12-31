/**
 * One application instead of three (2026-12-28): the editor inside the shared
 * bar. Real providers, real app component, real hook, storage double.
 *
 * Leaving through the bar (save first, stay when it fails) is covered in
 * startupAndSaveScreens.test.tsx and AppApi.flush.test.tsx.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { Config } from 'driver.js';
import type { DirectoryHandle } from '@airq/shared-storage';
import AppApi from '../AppApi';
import { AspectRatioProvider } from '../contexts/AspectRatioContext';
import { I18nProvider } from '../contexts/I18nContext';
import { LabelingProvider } from '../contexts/LabelingContext';
import { LayoutModeProvider } from '../contexts/LayoutModeContext';
import cs from '../locales/cs.json';
import en from '../locales/en.json';
import { markTourSeen } from '../onboarding/photoHelperTour';
import { competitionService } from '../services/competitionService';
import type { ApiPhotoSession } from '../types/api';
import type { CompetitionsIndex } from '../types/competition';
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';
import { OpfsLikeStorage, installBlobUrls, makeGate, openAllGates } from './support/opfsLikeStorage';
import { pdfButton } from './support/pdfExport';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
const { generatePDF, driver } = vi.hoisted(() => ({
  generatePDF: vi.fn(async (...args: unknown[]) => { void args; }),
  // Stands in for driver.js: records the configuration of every tour started.
  driver: vi.fn((config?: Config) => {
    void config;
    return { drive: () => {}, moveNext: () => {}, getActiveIndex: () => 0, destroy: () => {} };
  }),
}));
vi.mock('../utils/pdfGenerator', () => ({ generatePDF }));
vi.mock('driver.js', () => ({ driver }));
vi.mock('driver.js/dist/driver.css', () => ({}));
// jsdom cannot decode or draw images; the canvas has its own tests.
vi.mock('../components/PhotoEditorApi', () => ({ PhotoEditorApi: () => null }));

// Mounting the whole app takes seconds on a busy machine.
vi.setConfig({ testTimeout: 120_000 });
configure({ asyncUtilTimeout: 15_000 });

const ROOT = { path: '/' } as DirectoryHandle;
const INDEX_FILE = 'competitions-index.json';

/** Usage events sent while a test runs, as [name, data]. */
let events: Array<[string, unknown]> = [];
const page = window as unknown as { _t?: { send: (name: string, data?: unknown) => void } };

beforeEach(() => {
  storage = new OpfsLikeStorage();
  installBlobUrls(storage);
  resetCompetitionServiceCaches(competitionService);
  generatePDF.mockClear();
  driver.mockClear();
  events = [];
  page._t = { send: (name, data) => { events.push([name, data]); } };
  window.localStorage.clear();
  markTourSeen();
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true });
  window.matchMedia ??= ((query: string) => ({
    matches: false, media: query, onchange: null, addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => {
  openAllGates();
  cleanup();
  delete page._t;
  window.history.replaceState(null, '', '/');
  vi.restoreAllMocks();
});

/** Render the app and wait until a competition is open. */
async function openEditor() {
  render(
    <I18nProvider>
      <AspectRatioProvider>
        <LabelingProvider>
          <LayoutModeProvider><AppApi /></LayoutModeProvider>
        </LabelingProvider>
      </AspectRatioProvider>
    </I18nProvider>,
  );
  await screen.findByTestId('tools-row');
}

/** Store a competition with one photo on its first sheet. */
function storeCompetition(name: string) {
  const sets = {
    set1: {
      title: 'SP - TP5',
      photos: [{ id: 'p0', sessionId: 's', url: '', label: '', filename: 'p0.jpg', canvasState: makeCanvasState() }],
    },
    set2: { title: 'TP5 - FP', photos: [] },
  };
  const session: ApiPhotoSession = {
    id: 's', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
    mode: 'track', competition_name: name, sets, setsTrack: sets,
  };
  return competitionService.createCompetition(name, session);
}

const homeStep = () => document.querySelector<HTMLButtonElement>('[data-step="home"]')!;
const statusText = () => screen.queryByTestId('save-status')?.textContent ?? null;
/** One small edit that writes only `session.json`. */
const chooseLayout = (layout: 'landscape' | 'portrait') => {
  if (!screen.queryByRole('dialog', { name: cs.sheetSettings.title })) {
    fireEvent.click(screen.getByRole('button', { name: cs.sheetSettings.title }));
  }
  const option = screen.getByText(`${cs.layout[layout].name} ${cs.layout[layout].short}`);
  fireEvent.click(option);
  // While the settings are open, the rest of the page is hidden from a screen reader.
  fireEvent.keyDown(option, { key: 'Escape' });
};

describe('the editor does not manage competitions (PAR-PH-12, PAR-PH-N03)', () => {
  it('offers no list, no create, rename or delete, and no clean-up of old ones', async () => {
    // Old enough to be offered by the former clean-up dialog, which opened by itself.
    await storeCompetition('Stará');
    await storeCompetition('Otevřená');
    const index = (await storage.readJSON<CompetitionsIndex>(ROOT, INDEX_FILE))!;
    await storage.writeJSON(ROOT, INDEX_FILE, {
      ...index,
      competitions: index.competitions.map(c => (c.name === 'Stará'
        ? { ...c, createdAt: '2020-01-01T00:00:00.000Z', lastModified: '2020-01-01T00:00:00.000Z' }
        : c)),
    });
    await openEditor();
    expect(homeStep().getAttribute('aria-label')).toBe('Otevřená');
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByText('Stará')).toBeNull();
    expect(screen.queryByText(/přejmenovat|novou soutěž|smazat soutěž/i)).toBeNull();
  });
});

describe('a rename on the start page reaches the open editor', () => {
  it('shows the new name in the bar and prints it in the PDF', async () => {
    const { id } = await storeCompetition('Původní');
    await openEditor();
    expect(homeStep().getAttribute('aria-label')).toBe('Původní');

    // The start page in another tab changes the index; this tab is then shown.
    const index = (await storage.readJSON<CompetitionsIndex>(ROOT, INDEX_FILE))!;
    await storage.writeJSON(ROOT, INDEX_FILE, {
      ...index, competitions: index.competitions.map(c => (c.id === id ? { ...c, name: 'Nový název' } : c)),
    });
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(homeStep().getAttribute('aria-label')).toBe('Nový název'));

    fireEvent.click(pdfButton());
    await waitFor(() => expect(generatePDF).toHaveBeenCalledTimes(1));
    expect(generatePDF.mock.calls[0]).toContain('Nový název');
    expect(generatePDF.mock.calls[0]).not.toContain('Původní');
  });
});

describe('the save status never promises more than is true', () => {
  it('says nothing at first, "saving" until the LAST write ends, then "saved"', async () => {
    await openEditor();
    expect(statusText()).toBeNull();

    const gates = [makeGate(), makeGate()];
    let started = 0;
    storage.beforeWrite = (w) => (w.kind === 'json' && w.name === 'session.json' ? gates[started++]?.opened : undefined);
    chooseLayout('portrait');
    await waitFor(() => expect(started).toBe(1));
    expect(statusText()).toBe('Ukládám…');
    // A second change while the first is being written.
    chooseLayout('landscape');
    await act(async () => { gates[0].open(); });
    await waitFor(() => expect(started).toBe(2));
    expect(statusText()).toBe('Ukládám…');
    await act(async () => { gates[1].open(); });
    await waitFor(() => expect(statusText()).toBe('Uloženo'));
  });

  it('says "not saved" after a failure, although an earlier save succeeded', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await openEditor();
    chooseLayout('portrait');
    await waitFor(() => expect(statusText()).toBe('Uloženo'));

    storage.beforeWrite = (w) => {
      if (w.kind === 'json' && w.name === 'session.json') throw new Error('disk full');
    };
    chooseLayout('landscape');
    await waitFor(() => expect(statusText()).toBe('Neuloženo'));

    storage.beforeWrite = null;
    fireEvent.click(screen.getByRole('button', { name: cs.common.retry }));
    await waitFor(() => expect(statusText()).toBe('Uloženo'));
  });
});

describe('the guided tour is offered, not forced', () => {
  it('starts only from the offer or the help button, and is offered once', async () => {
    window.localStorage.clear();
    await openEditor();
    const offer = await screen.findByTestId('tour-offer');
    expect(driver).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Spustit prohlídku' }));
    await waitFor(() => expect(driver).toHaveBeenCalledTimes(1));
    expect(offer.isConnected).toBe(false);
    expect(driver.mock.calls[0][0]?.progressText).toBe('{{current}} z {{total}}');
    expect(events).toContainEqual(['tour_started', { tour: 'main', start: 'auto' }]);

    fireEvent.click(document.querySelector('[data-tour="help"]')!);
    await waitFor(() => expect(driver).toHaveBeenCalledTimes(2));
    expect(events).toContainEqual(['tour_started', { tour: 'main', start: 'manual' }]);

    cleanup();
    await openEditor();
    // Longer than the delay of the offer (600 ms).
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 900)); });
    expect(screen.queryByTestId('tour-offer')).toBeNull();
  });
});

describe('language', () => {
  it('switches the whole page at once and remembers it', async () => {
    await openEditor();
    expect(document.title).toBe('Foto editor · AirQ');
    expect(document.documentElement.lang).toBe('cs');

    await act(async () => { fireEvent.click(screen.getByTestId('language')); });
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Photo Editor');
    expect(screen.getByRole('group', { name: en.mode.title })).toBeInTheDocument();
    expect(screen.queryByText(cs.mode.title)).toBeNull();
    expect(document.title).toBe('Photo Editor · AirQ');
    expect(document.documentElement.lang).toBe('en');
    expect(window.localStorage.getItem('app-locale')).toBe('en');
    expect(events).toContainEqual(['language_changed', { language: 'en' }]);
  });
});

// Review of 2026-12-28: the editor stayed usable after its competition was deleted
// on the start page, and its next save brought the competition back.
describe('a competition deleted on the start page while the editor is open', () => {
  const folderOf = async (id: string) =>
    storage.getDirectoryHandle(await storage.getDirectoryHandle(ROOT, 'competitions'), id, { create: false });
  /** What the start page does on the web: empties the folder, then drops the entry. */
  const deleteElsewhere = async (id: string) => {
    await storage.clearDirectory(await folderOf(id));
    const index = (await storage.readJSON<CompetitionsIndex>(ROOT, INDEX_FILE))!;
    await storage.writeJSON(ROOT, INDEX_FILE, { ...index, competitions: index.competitions.filter(c => c.id !== id), activeCompetitionId: null });
  };

  it.each([
    ['on return to the page', () => act(() => { document.dispatchEvent(new Event('visibilitychange')); })],
    ['on the next edit', () => { chooseLayout('portrait'); }],
  ])('is closed %s and stays deleted', async (_when, trigger) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await storeCompetition('Jiná');
    const { id } = await storeCompetition('Smazaná');
    window.history.replaceState(null, '', `/?competitionId=${id}`);
    await openEditor();
    await deleteElsewhere(id);
    trigger();
    await act(async () => {});
    expect(await screen.findByText(cs.startup.notFound.title)).toBeTruthy();
    expect(await storage.readJSON(await folderOf(id), 'session.json')).toBeNull();
    await competitionService.flushPendingWrites();
    expect(await storage.readJSON(await folderOf(id), 'session.json')).toBeNull();
  });

  // Second review of 2026-12-28: a big import takes seconds, long enough to go to
  // the start page and delete the competition whose photos are being stored.
  it('stays deleted when that happened while its photos were being stored', async () => {
    const created = await storeCompetition('Smazaná');
    const loaded = (await competitionService.getCompetition(created.id))!;
    const url = URL.createObjectURL(new Blob(['x'], { type: 'image/jpeg' }));
    const photo = { ...loaded.session.sets.set1.photos[0], id: 'new', filename: 'new.jpg', url };
    const sets = { ...loaded.session.sets, set2: { title: '', photos: [photo] } };
    const gate = makeGate();
    let storing = false;
    storage.beforeWrite = async (write) => { if (write.kind === 'photo') { storing = true; await gate.opened; } };
    const save = competitionService.updateCompetition({ ...loaded, session: { ...loaded.session, sets } });
    const outcome = expect(save).rejects.toMatchObject({ name: 'NotFoundError' });
    await waitFor(() => expect(storing).toBe(true));
    await deleteElsewhere(created.id);
    gate.open();
    await outcome;
    expect(await storage.readJSON(await folderOf(created.id), 'session.json')).toBeNull();
    expect(await competitionService.wasDeleted(created.id)).toBe(true);
  });

  it('is saved under the lock the start page takes for renaming and deleting', async () => {
    const created = await storeCompetition('Otevřená');
    const loaded = (await competitionService.getCompetition(created.id))!;
    const request = vi.fn(async (_name: string, _options: LockOptions, run: () => Promise<unknown>) => run());
    vi.stubGlobal('navigator', Object.create(navigator, { locks: { value: { request } } }));
    try {
      await competitionService.updateCompetition(loaded);
    } finally {
      vi.unstubAllGlobals();
    }
    expect(request).toHaveBeenCalledWith(`airq-session-${created.id}`, expect.anything(), expect.any(Function));
  });
});

describe('saving the whole competition to a file (2026-12-29)', () => {
  const openMenu = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Nabídka soutěže' }));
    fireEvent.click(await screen.findByRole('menuitem', { name: 'Uložit soutěž do souboru' }));
  };
  const dialogText = () => document.querySelector('[data-project-dialog="save"]')?.textContent ?? '';

  it('stores the last changes first; what cannot be stored is never left out in silence', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    await storeCompetition('Plzeň');
    await openEditor();
    storage.beforeWrite = (w) => { if (w.kind === 'json' && w.name === 'session.json') throw new Error('disk full'); };
    chooseLayout('portrait');
    await openMenu();
    await waitFor(() => expect(dialogText()).toContain('Poslední změny se nepodařilo uložit'));
    expect(document.querySelector('[data-action="write"]')).toBeNull();

    storage.beforeWrite = null;
    fireEvent.click(document.querySelector('[data-action="retry"]')!);
    // The stored photo is missing here, which only means that saving was reached.
    await waitFor(() => expect(dialogText()).toContain('p0.jpg – soubor fotky chybí'));
    const [{ id }] = (await storage.readJSON<CompetitionsIndex>(ROOT, INDEX_FILE))!.competitions;
    expect(await storage.readJSON({ path: `/competitions/${id}` } as DirectoryHandle, 'session.json')).toMatchObject({ layoutMode: 'portrait' });
  });
});

describe('the layout of a competition that does not say it (2026-12-29)', () => {
  const session = (id: string) => storage.readJSON<Record<string, unknown>>({ path: `/competitions/${id}` } as DirectoryHandle, 'session.json');
  const index = () => storage.readJSON<CompetitionsIndex>(ROOT, INDEX_FILE);

  it('is stored when the editor opens it, and is no edit of the user', async () => {
    const { id } = await storeCompetition('Plzeň');
    window.localStorage.setItem('photo-layout-mode', 'portrait');
    const before = (await session(id))!;
    const listed = await index();
    expect(before.layoutMode).toBeUndefined();

    await openEditor();
    await waitFor(async () => expect(await session(id)).toEqual({ ...before, layoutMode: 'portrait' }));
    expect(await index()).toEqual(listed);
    expect(statusText()).toBeNull();
  });

  it('is left alone when the competition has one', async () => {
    const { id } = await storeCompetition('Plzeň');
    const path = { path: `/competitions/${id}` } as DirectoryHandle;
    await storage.writeJSON(path, 'session.json', { ...(await session(id)), layoutMode: 'landscape' });
    window.localStorage.setItem('photo-layout-mode', 'portrait');
    const written = vi.fn();
    storage.beforeWrite = (w) => { if (w.kind === 'json') written(w.name); };
    await openEditor();
    expect(await session(id)).toMatchObject({ layoutMode: 'landscape' });
    expect(written).not.toHaveBeenCalledWith('session.json');
  });

  it('does not stop the editor when it cannot be stored', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await storeCompetition('Plzeň');
    storage.beforeWrite = () => { throw new Error('disk full'); };
    await openEditor();
    expect(homeStep().getAttribute('aria-label')).toBe('Plzeň');
  });
});
