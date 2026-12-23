/**
 * Regressions of 2026-12-23 seen from the screen, in both languages: the
 * endless "Creating New Session..." box (UX-12, PAR-PH-05), the unreported
 * failed photos (LPH-02), and the crash on a session saved with an overfilled
 * set (LPH-03, LPH-25). Real providers, real app component, real hook.
 */
import '@testing-library/jest-dom/vitest';
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import AppApi from '../AppApi';
import { SaveProblemAlert } from '../components/SaveProblemAlert';
import { StartupScreen } from '../components/StartupScreen';
import { TurningPointLayout } from '../components/TurningPointLayout';
import { AspectRatioProvider } from '../contexts/AspectRatioContext';
import { I18nProvider } from '../contexts/I18nContext';
import { LabelingProvider } from '../contexts/LabelingContext';
import { LayoutModeProvider } from '../contexts/LayoutModeContext';
import type { StartupFailure } from '../hooks/useCompetitionSystem';
import cs from '../locales/cs.json';
import en from '../locales/en.json';
import { competitionService } from '../services/competitionService';
import type { ApiPhoto, ApiPhotoSession } from '../types/api';
import { goToStart } from '../utils/goToStart';
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';
import { OpfsLikeStorage, installBlobUrls } from './support/opfsLikeStorage';

let storage: OpfsLikeStorage;

vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
const { generatePDF } = vi.hoisted(() => ({ generatePDF: vi.fn(async () => {}) }));
vi.mock('../utils/pdfGenerator', () => ({ generatePDF }));
// jsdom cannot decode or draw images; the canvas has its own tests.
vi.mock('../components/PhotoEditorApi', () => ({ PhotoEditorApi: () => null }));

// Several cases render the whole app; the default 5 s is not enough on a busy
// machine.
vi.setConfig({ testTimeout: 30_000 });

const LANGUAGES = [['cz', cs], ['en', en]] as const;

beforeEach(() => {
  storage = new OpfsLikeStorage();
  installBlobUrls(storage);
  resetCompetitionServiceCaches(competitionService);
  generatePDF.mockClear();
  // The onboarding tour would start by itself over the screen under test.
  window.localStorage.clear();
  window.matchMedia ??= ((query: string) => ({
    matches: false, media: query, onchange: null, addListener: () => {}, removeListener: () => {},
    addEventListener: () => {}, removeEventListener: () => {}, dispatchEvent: () => false,
  })) as typeof window.matchMedia;
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
  delete window.electronAPI;
  vi.restoreAllMocks();
});

const Providers = ({ children }: { children: ReactNode }) => (
  <I18nProvider>
    <AspectRatioProvider>
      <LabelingProvider>
        <LayoutModeProvider>{children}</LayoutModeProvider>
      </LabelingProvider>
    </AspectRatioProvider>
  </I18nProvider>
);
const show = (ui: ReactNode) => render(<Providers>{ui}</Providers>);

const makePhotos = (count: number): ApiPhoto[] =>
  Array.from({ length: count }, (_, i) => ({
    id: `p${i}`, sessionId: 's', url: '', label: '', filename: `p${i}.jpg`, canvasState: makeCanvasState(),
  }));

describe('start-up screen', () => {
  describe.each(LANGUAGES)('in %s', (locale, texts) => {
    beforeEach(() => { window.localStorage.setItem('app-locale', locale); });

    it('shows that it is loading, with a way back', async () => {
      const onGoToStart = vi.fn();
      show(<StartupScreen failure={null} onRetry={vi.fn()} onGoToStart={onGoToStart} />);
      expect(await screen.findByText(texts.startup.loading)).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: texts.common.retry })).toBeNull();
      fireEvent.click(screen.getByRole('button', { name: texts.app.backToMenu }));
      expect(onGoToStart).toHaveBeenCalledTimes(1);
    });

    it.each<[StartupFailure, { title: string; body: string }]>([
      ['not-found', texts.startup.notFound],
      ['unreadable', texts.startup.unreadable],
      ['unsupported', texts.startup.unsupported],
      ['storage', texts.startup.storage],
    ])('explains "%s" and offers a retry', async (failure, text) => {
      const onRetry = vi.fn();
      show(<StartupScreen failure={failure} onRetry={onRetry} onGoToStart={vi.fn()} />);
      expect(await screen.findByText(text.title)).toBeInTheDocument();
      expect(screen.getByText(text.body)).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: texts.common.retry }));
      expect(onRetry).toHaveBeenCalledTimes(1);
    });
  });

  it('the app ends on "not found" for an unknown competition in the address', async () => {
    window.history.replaceState(null, '', '/?competitionId=comp-gone');
    show(<AppApi />);
    expect(await screen.findByText(cs.startup.notFound.title, {}, { timeout: 10000 })).toBeInTheDocument();
    expect(screen.queryByText('Creating New Session...')).toBeNull();
  });
});

describe('back to start', () => {
  it('saves first, then uses the desktop launcher when there is one', async () => {
    const order: string[] = [];
    window.electronAPI = {
      goHome: async () => { order.push('home'); },
    } as unknown as typeof window.electronAPI;
    await goToStart(async () => { order.push('flush'); });
    expect(order).toEqual(['flush', 'home']);
  });
});

describe('unsaved photos alert', () => {
  it.each(LANGUAGES)('names the photos and shows the retry running (%s)', async (locale, texts) => {
    window.localStorage.setItem('app-locale', locale);
    let finish = () => {};
    const onRetry = vi.fn(() => new Promise<void>(resolve => { finish = resolve; }));
    show(
      <SaveProblemAlert
        problem={{ sessionFailed: false, photos: [{ id: '1', filename: 'IMG_1.jpg' }, { id: '2', filename: 'IMG_2.jpg' }] }}
        onRetry={onRetry}
      />,
    );
    expect(await screen.findByText(texts.saveProblem.photosTitle.replace('{{count}}', '2'))).toBeInTheDocument();
    expect(screen.getAllByRole('listitem').map(li => li.textContent)).toEqual(['IMG_1.jpg', 'IMG_2.jpg']);

    fireEvent.click(screen.getByRole('button', { name: texts.common.retry }));
    expect(screen.getByRole('button', { name: texts.saveProblem.retrying })).toBeDisabled();
    await act(async () => { finish(); });
    expect(screen.getByRole('button', { name: texts.common.retry })).toBeEnabled();
  });
});

describe('sets and their capacity', () => {
  it('LPH-03: opens a session saved with 25 photos in a set, warns, and refuses the PDF', async () => {
    const sets = { set1: { title: 'Trať', photos: makePhotos(25) }, set2: { title: '', photos: makePhotos(1) } };
    const session: ApiPhotoSession = {
      id: 's', version: 1, createdAt: '2026-12-01T00:00:00.000Z', updatedAt: '2026-12-01T00:00:00.000Z',
      mode: 'track', competition_name: 'Old', sets, setsTrack: sets,
    };
    await competitionService.createCompetition('Old', session);
    show(<AppApi />);

    const warning = cs.sets.overfilled
      .replace('{{setName}}', cs.sets.set1).replace('{{count}}', '25').replace('{{hidden}}', '15');
    expect(await screen.findByText(warning, {}, { timeout: 15000 })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: cs.actions.generatePdf }));
    expect(await screen.findByText(cs.pdf.error.overfilled)).toBeInTheDocument();
    expect(generatePDF).not.toHaveBeenCalled();
  });

  it('LPH-25: only a rally page that looks full offers a 10th photo', async () => {
    const page = (count: number, isPrecision: boolean) => (
      <Providers>
        <TurningPointLayout
          set1={{ title: '', photos: makePhotos(count) }} set2={{ title: '', photos: [] }}
          loading={false} error={null} totalPhotoCount={count} isPrecision={isPrecision}
          onFilesDropped={vi.fn()} onPhotoClick={vi.fn()} onPhotoUpdate={vi.fn()} onPhotoRemove={vi.fn()} onPhotoMove={vi.fn()}
        />
      </Providers>
    );
    const { rerender } = render(page(8, false));
    await waitFor(() => expect(screen.getByText(cs.turningpoint.page1)).toBeInTheDocument());
    expect(screen.queryByText(cs.turningpoint.roomForTenth)).toBeNull();
    rerender(page(9, false));
    expect(screen.getByText(cs.turningpoint.roomForTenth)).toBeInTheDocument();
    rerender(page(10, false));
    expect(screen.queryByText(cs.turningpoint.roomForTenth)).toBeNull();
    // Precision was asked to end at 9 (feedback 2026-04-18), so no invitation.
    rerender(page(9, true));
    expect(screen.queryByText(cs.turningpoint.roomForTenth)).toBeNull();
  });

  it('precision turning points are offered 9 photos, rally 20 (feedback 2026-04-18)', async () => {
    const empty = (isPrecision: boolean) => (
      <Providers>
        <TurningPointLayout
          set1={{ title: '', photos: [] }} set2={{ title: '', photos: [] }}
          loading={false} error={null} totalPhotoCount={0} isPrecision={isPrecision}
          onFilesDropped={vi.fn()} onPhotoClick={vi.fn()} onPhotoUpdate={vi.fn()} onPhotoRemove={vi.fn()} onPhotoMove={vi.fn()}
        />
      </Providers>
    );
    // One line together with the file-size limit, hence the regular expression.
    const offered = (count: number) => new RegExp(
      `\\b${cs.upload.slotsAvailable.replace('{{count}}', String(count)).replace('{{slotText}}', cs.upload.slots)}`,
    );
    const { rerender } = render(empty(true));
    expect(await screen.findByText(offered(9))).toBeInTheDocument();
    rerender(empty(false));
    expect(screen.getByText(offered(20))).toBeInTheDocument();
  });
});
