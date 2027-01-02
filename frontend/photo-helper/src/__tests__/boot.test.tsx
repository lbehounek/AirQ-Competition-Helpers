import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import { resetStorage } from '@airq/shared-storage';
import { MemoryDirectory, installOpfs } from '../../../shared-storage/__tests__/support/inMemoryOpfs';
import { resolveDiscipline, setBootDiscipline } from '../utils/parseDiscipline';

vi.mock('../AppApi', () => ({ default: () => <i data-testid="editor">{resolveDiscipline(window.location.search)}</i> }));

import { Boot } from '../Boot';
import { I18nProvider } from '../contexts/I18nContext';

const start = () => render(<I18nProvider><Boot /></I18nProvider>);

const list = JSON.stringify({
  version: 1, activeCompetitionId: 'c1',
  competitions: [{ id: 'c1', name: 'Závod', createdAt: '2026-12-01T00:00:00Z', lastModified: '2026-12-01T00:00:00Z', discipline: 'precision' }],
});

let uninstall: () => void;
beforeEach(() => {
  resetStorage();
  vi.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  uninstall();
  resetStorage();
  setBootDiscipline(null);
  window.history.replaceState(null, '', '/');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the discipline at the start of the editor (2026-12-30)', () => {
  it('is the one in the list, not the one in an old address', async () => {
    const opfs = new MemoryDirectory();
    await opfs.putText('competitions-index.json', list);
    uninstall = installOpfs(async () => opfs);
    window.history.replaceState(null, '', '/?competitionId=c1&discipline=rally');
    start();
    expect(await screen.findByTestId('editor')).toHaveTextContent('precision');
  });

  it.each(['/', '/?discipline=rally'])('is the one of the active competition when the address (%s) names none', async (address) => {
    const opfs = new MemoryDirectory();
    await opfs.putText('competitions-index.json', list);
    uninstall = installOpfs(async () => opfs);
    window.history.replaceState(null, '', address);
    start();
    expect(await screen.findByTestId('editor')).toHaveTextContent('precision');
  });

  it('is the one in the address when the storage never answers', async () => {
    vi.useFakeTimers();
    uninstall = installOpfs(() => new Promise<never>(() => {}));
    window.history.replaceState(null, '', '/?competitionId=c1&discipline=precision');
    start();
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(screen.queryByTestId('editor')).toBeNull();
    expect(screen.getByRole('status')).not.toBeEmptyDOMElement(); // not an empty page
    await act(async () => { await vi.advanceTimersByTimeAsync(1000); });
    expect(screen.getByTestId('editor')).toHaveTextContent('precision');
  });

  // 2027-01-02: an unknown discipline fell to rally, and the first save wrote the titles of a rally.
  it.each<[string, string, boolean, RegExp]>([
    ['the list of the web', '/?competitionId=c1', false, /Načtěte stránku znovu/],
    ['the address of the Windows app', '/?competitionId=c1&discipline=glider', true, /Aktualizujte aplikaci/],
  ])('a competition of a newer version is not opened: %s', async (_what, address, isWindows, advice) => {
    const opfs = new MemoryDirectory();
    await opfs.putText('competitions-index.json', list.replace('"precision"', '"glider"'));
    uninstall = installOpfs(async () => opfs);
    if (isWindows) window.electronAPI = { isElectron: true } as typeof window.electronAPI;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    window.history.replaceState(null, '', address);
    try {
      start();
      expect(await screen.findByText('Soutěž je z novější verze aplikace')).toBeInTheDocument();
      expect(screen.getByText(advice)).toBeInTheDocument();
      expect(screen.queryByTestId('editor')).toBeNull();
    } finally {
      delete window.electronAPI;
    }
  });
});
