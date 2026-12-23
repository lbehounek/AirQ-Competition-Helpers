import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { cleanup, configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { DirectoryHandle } from '@airq/shared-storage';
import { CleanupModal } from '../components/CleanupModal';
import { useCompetitionSystem } from '../hooks/useCompetitionSystem';
import { competitionService } from '../services/competitionService';
import type { CompetitionMetadata, CompetitionsIndex } from '../types/competition';
import { resetCompetitionServiceCaches } from './support/testHelpers';
import { InMemoryStorage } from './support/inMemoryStorage';

// Regressions, 2026-12-23: STO-13 / LPH-13 / UX-06 / PAR-PH-N08 (the start-up
// clean-up dialog offered the OPEN competition, already ticked, by creation
// date, and also ran under the desktop launcher) and PAR-PH-04 / ARC-05 /
// PAR-MC-N05 / SEC-N10 / STO-14 (emptied folders of deleted competitions came
// back as ghost entries).
//
// The dialog is rendered on top of the real hook, the real service and an
// in-memory storage, so "was it deleted" is read from the stored files.

// Mounting MUI on a loaded machine takes seconds; a slow run is not a failure.
vi.setConfig({ testTimeout: 120_000, hookTimeout: 60_000 });
configure({ asyncUtilTimeout: 15_000 });

let storageMock: InMemoryStorage;

/**
 * Lets a delete held back by a test finish. Called again after every test: the
 * service's write queue is a module singleton, so a delete left hanging by a
 * failed assertion would block every later test too.
 */
let releaseDelete = () => {};

vi.mock('@airq/shared-storage', async () => {
  const actual = await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage');
  return {
    ...actual,
    initStorage: vi.fn(async () => storageMock),
    getStorage: vi.fn(() => storageMock),
  };
});

// Keys instead of texts, with the params appended, so assertions do not depend
// on wording but still see the numbers and names shown to the user.
vi.mock('../contexts/I18nContext', () => {
  const t = (key: string, params?: Record<string, unknown>) =>
    params ? `${key}:${JSON.stringify(params)}` : key;
  return { useI18n: () => ({ t, locale: 'cz' }) };
});

const ROOT = { path: '/' } as DirectoryHandle;
const INDEX_FILE = 'competitions-index.json';
const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();

const emptySets = () => ({ set1: { title: '', photos: [] }, set2: { title: '', photos: [] } });

/** Write one competition folder; returns its index entry. Ages are in days. */
async function seed(id: string, created: number, changed: number): Promise<CompetitionMetadata> {
  const competitions = await storageMock.getDirectoryHandle(ROOT, 'competitions', { create: true });
  const dir = await storageMock.getDirectoryHandle(competitions, id, { create: true });
  await storageMock.getDirectoryHandle(dir, 'photos', { create: true });
  await storageMock.writeJSON(dir, 'session.json', {
    id: `session-${id}`,
    version: 1,
    createdAt: daysAgo(created),
    updatedAt: daysAgo(changed),
    mode: 'track',
    competition_name: `Name ${id}`,
    sets: emptySets(),
    setsTrack: emptySets(),
    setsTurning: emptySets(),
  });
  return {
    id,
    name: `Name ${id}`,
    createdAt: daysAgo(created),
    lastModified: daysAgo(changed),
    photoCount: 0,
    isActive: false,
  };
}

const writeIndex = (competitions: CompetitionMetadata[], activeCompetitionId: string | null) =>
  storageMock.writeJSON(ROOT, INDEX_FILE, { competitions, activeCompetitionId, version: 1 });

const storedIds = async () =>
  (await storageMock.readJSON<CompetitionsIndex>(ROOT, INDEX_FILE))!.competitions.map((c) => c.id);

const hasSession = async (id: string) =>
  (await storageMock.readJSON({ path: `/competitions/${id}` } as DirectoryHandle, 'session.json')) !== null;

/** The dialog wired exactly as AppApi wires it. */
async function renderEditorCleanup() {
  function Harness() {
    const system = useCompetitionSystem();
    return (
      <>
        <output data-testid="state">
          {system.loading ? 'loading' : `open=${system.currentCompetition?.id}`}
        </output>
        <CleanupModal
          open={system.cleanupCandidates.length > 0}
          candidates={system.cleanupCandidates}
          onConfirm={system.performCleanup}
          onCancel={system.dismissCleanup}
          loading={system.loading}
        />
      </>
    );
  }
  render(<Harness />);
  await waitFor(() => expect(screen.getByTestId('state').textContent).toMatch(/^open=/));
}

const deleteButton = () => screen.getByRole('button', { name: /cleanup\.(deleteSelected|deleting)/ });

beforeEach(() => {
  storageMock = new InMemoryStorage();
  resetCompetitionServiceCaches(competitionService);
});

afterEach(async () => {
  releaseDelete();
  await competitionService.flushPendingWrites();
  cleanup();
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
  delete (window as { electronAPI?: unknown }).electronAPI;
});

describe('editor clean-up dialog', () => {
  it('never lists the open competition and ticks nothing in advance', async () => {
    await writeIndex([await seed('comp-open', 60, 60), await seed('comp-old', 60, 60)], 'comp-open');
    await renderEditorCleanup();

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Name comp-old')).toBeTruthy();
    expect(within(dialog).queryByText('Name comp-open')).toBeNull();
    const boxes = within(dialog).getAllByRole<HTMLInputElement>('checkbox');
    expect(boxes.map((b) => b.checked)).toEqual([false]);
    expect((deleteButton() as HTMLButtonElement).disabled).toBe(true);
  });

  // Review of PR #151, finding F5, 2026-12-23: an entry without a readable last
  // change is judged by its creation date, but was shown as "Invalid Date".
  it('shows the creation date when the last change is unreadable', async () => {
    const damaged = { ...(await seed('comp-damaged', 60, 60)), lastModified: 'nonsense' };
    await writeIndex([await seed('comp-open', 1, 1), damaged], 'comp-open');
    await renderEditorCleanup();
    const line = await screen.findByText(/^cleanup\.lastChange/);
    expect(line.textContent).toContain(new Date(daysAgo(60)).toLocaleDateString('cs-CZ'));
  });

  it('stays closed for a competition created long ago but changed recently', async () => {
    await writeIndex([await seed('comp-open', 5, 1), await seed('comp-early', 60, 2)], 'comp-open');
    await renderEditorCleanup();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('stays closed when the desktop launcher manages competitions', async () => {
    (window as { electronAPI?: unknown }).electronAPI = {};
    window.history.replaceState(null, '', '/?competitionId=comp-open');
    await writeIndex([await seed('comp-open', 5, 1), await seed('comp-old', 60, 60)], 'comp-open');
    await renderEditorCleanup();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('deletes the ticked competition and leaves the open one alone', async () => {
    await writeIndex([await seed('comp-open', 60, 60), await seed('comp-old', 60, 60)], 'comp-open');
    await renderEditorCleanup();
    for (const box of await screen.findAllByRole('checkbox')) {
      if (!(box as HTMLInputElement).checked) fireEvent.click(box);
    }
    fireEvent.click(deleteButton());

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await storedIds()).toEqual(['comp-open']);
    expect(await hasSession('comp-open')).toBe(true);
    expect(await hasSession('comp-old')).toBe(false);
    expect(screen.getByTestId('state').textContent).toBe('open=comp-open');
  });

  it('shows the running delete, names what failed and lets the user retry', async () => {
    await writeIndex(
      [await seed('comp-open', 1, 1), await seed('comp-stuck', 60, 60), await seed('comp-old', 60, 50)],
      'comp-open',
    );
    const realClear = storageMock.clearDirectory.bind(storageMock);
    let stuck = true;
    const gate = new Promise<void>((resolve) => { releaseDelete = resolve; });
    vi.spyOn(storageMock, 'clearDirectory').mockImplementation(async (dir) => {
      await gate;
      if (stuck && dir.path.endsWith('comp-stuck')) throw new Error('locked');
      return realClear(dir);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderEditorCleanup();
    for (const box of await screen.findAllByRole('checkbox')) {
      if (!(box as HTMLInputElement).checked) fireEvent.click(box);
    }
    fireEvent.click(deleteButton());
    await waitFor(() => expect(deleteButton().textContent).toBe('cleanup.deleting'));
    expect((deleteButton() as HTMLButtonElement).disabled).toBe(true);
    releaseDelete();

    // One failure does not stop the other delete, and it is reported by name.
    const alert = await screen.findByText(/cleanup\.failed/);
    expect(alert.textContent).toContain('Name comp-stuck');
    expect(alert.textContent).not.toContain('Name comp-old');
    expect((await storedIds()).sort()).toEqual(['comp-open', 'comp-stuck']);

    stuck = false;
    fireEvent.click(deleteButton());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await storedIds()).toEqual(['comp-open']);
  });

  // Review of PR #151, finding F4, 2026-12-23: a spared competition was offered
  // for a retry that is refused every time, because it compares with the same
  // old list.
  it('names a spared competition apart from a failed one and retries only the failed one', async () => {
    const [open, edited, stuckOne] = [
      await seed('comp-open', 1, 1), await seed('comp-edited', 60, 60), await seed('comp-stuck', 60, 50),
    ];
    await writeIndex([open, edited, stuckOne], 'comp-open');
    const realClear = storageMock.clearDirectory.bind(storageMock);
    let stuck = true;
    vi.spyOn(storageMock, 'clearDirectory').mockImplementation(async (dir) => {
      if (stuck && dir.path.endsWith('comp-stuck')) throw new Error('locked');
      return realClear(dir);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderEditorCleanup();
    for (const box of await screen.findAllByRole('checkbox')) fireEvent.click(box);
    // Another tab saves the competition while this dialog still lists it.
    await writeIndex([open, { ...edited, lastModified: daysAgo(0) }, stuckOne], 'comp-open');
    fireEvent.click(deleteButton());

    const failed = await screen.findByText(/cleanup\.failed/);
    expect(failed.textContent).toContain('Name comp-stuck');
    expect(failed.textContent).not.toContain('Name comp-edited');
    const spared = screen.getByText(/cleanup\.spared/);
    expect(spared.textContent).toContain('Name comp-edited');
    expect(spared.textContent).not.toContain('Name comp-stuck');
    expect(screen.getAllByRole('checkbox')).toHaveLength(1);

    stuck = false;
    fireEvent.click(deleteButton());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect((await storedIds()).sort()).toEqual(['comp-edited', 'comp-open']);
  });

  it('stays open to name what was spared, offering only "Close"', async () => {
    const [open, edited] = [await seed('comp-open', 1, 1), await seed('comp-edited', 60, 60)];
    await writeIndex([open, edited], 'comp-open');
    await renderEditorCleanup();
    fireEvent.click(await screen.findByRole('checkbox'));
    await writeIndex([open, { ...edited, lastModified: daysAgo(0) }], 'comp-open');
    fireEvent.click(deleteButton());

    const spared = await screen.findByText(/cleanup\.spared/);
    expect(spared.textContent).toContain('Name comp-edited');
    expect(screen.queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText(/cleanup\.failed/)).toBeNull();
    expect(within(screen.getByRole('dialog')).getAllByRole('button').map((b) => b.textContent))
      .toEqual(['cleanup.close']);
    fireEvent.click(screen.getByRole('button', { name: 'cleanup.close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await storedIds()).toEqual(['comp-open', 'comp-edited']);
  });
});

describe('competitionService.performCleanup', () => {
  it('refuses the open and the active competition even when asked to delete them', async () => {
    const [open, active, old] = [
      await seed('comp-open', 60, 60),
      await seed('comp-active', 60, 60),
      await seed('comp-old', 60, 60),
    ];
    await writeIndex([open, active, old], 'comp-active');
    vi.spyOn(console, 'error').mockImplementation(() => {});

    // Reachable with a second tab: it can switch the active competition while
    // this tab still shows the dialog.
    const { failed, spared } = await competitionService.performCleanup(
      [open, active, old].map((competition) => ({ competition, changedAt: Date.parse(competition.lastModified), reason: 'age' as const })),
      'comp-open',
    );
    expect(await storedIds()).toEqual(['comp-open', 'comp-active']);
    expect(await hasSession('comp-open')).toBe(true);
    expect(spared.map((c) => c.competition.id)).toEqual(['comp-open', 'comp-active']);
    expect(failed).toEqual([]);
  });

  // Review of the clean-up change, 2026-12-23: the list is as old as the open
  // dialog, and a second tab may have worked on a listed competition since.
  it('spares a competition edited since it was listed, deletes the untouched one', async () => {
    const [open, edited, routed, old] = [
      await seed('comp-open', 1, 1),
      await seed('comp-edited', 60, 60),
      await seed('comp-routed', 60, 50),
      await seed('comp-old', 60, 45),
    ];
    await writeIndex([open, edited, routed, old], 'comp-open');
    const listed = await competitionService.detectCleanupCandidates();
    expect(listed.map((c) => c.competition.id)).toEqual(['comp-edited', 'comp-routed', 'comp-old']);
    vi.spyOn(console, 'error').mockImplementation(() => {});

    // The other tab: photos of one, only the route (never in the index) of the other.
    await writeIndex([open, { ...edited, lastModified: daysAgo(0) }, routed, old], 'comp-open');
    const corridors = await storageMock.getDirectoryHandle(
      { path: '/competitions/comp-routed' } as DirectoryHandle, 'corridors', { create: true },
    );
    await storageMock.writeJSON(corridors, 'session.json', { updatedAt: daysAgo(0) });

    const { failed, spared } = await competitionService.performCleanup(listed, 'comp-open');
    expect(await storedIds()).toEqual(['comp-open', 'comp-edited', 'comp-routed']);
    expect(await hasSession('comp-edited')).toBe(true);
    expect(await hasSession('comp-routed')).toBe(true);
    expect(spared.map((c) => c.competition.id)).toEqual(['comp-edited', 'comp-routed']);
    expect(failed).toEqual([]);
  });
});

describe('a delete the browser did not finish', () => {
  // Review of PR #151, finding F1, 2026-12-23: OPFS `clearDirectory` swallows a
  // locked file and resolves, so the entry was dropped and the clean-up reported
  // success while the photos kept taking up space with nothing pointing at them.
  it('keeps the entry and names the competition when files are left behind', async () => {
    await writeIndex(
      [await seed('comp-open', 1, 1), await seed('comp-stuck', 60, 60), await seed('comp-old', 60, 50)],
      'comp-open',
    );
    const realClear = storageMock.clearDirectory.bind(storageMock);
    let stuck = true;
    vi.spyOn(storageMock, 'clearDirectory').mockImplementation(async (dir) => {
      if (stuck && dir.path.endsWith('comp-stuck')) return; // resolves, removes nothing
      await realClear(dir);
    });
    vi.spyOn(console, 'error').mockImplementation(() => {});

    await renderEditorCleanup();
    for (const box of await screen.findAllByRole('checkbox')) fireEvent.click(box);
    fireEvent.click(deleteButton());

    const alert = await screen.findByText(/cleanup\.failed/);
    expect(alert.textContent).toContain('Name comp-stuck');
    expect(alert.textContent).not.toContain('Name comp-old');
    expect((await storedIds()).sort()).toEqual(['comp-open', 'comp-stuck']);

    // Once the lock is gone, the same button finishes the job.
    stuck = false;
    fireEvent.click(deleteButton());
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await storedIds()).toEqual(['comp-open']);
    expect(await hasSession('comp-stuck')).toBe(false);
  });
});

describe('rebuilding the competitions index', () => {
  it('skips the empty folders deletion leaves behind', async () => {
    await writeIndex([await seed('comp-a', 5, 5), await seed('comp-b', 4, 4)], 'comp-b');
    await competitionService.deleteCompetition('comp-a');
    await competitionService.deleteCompetition('comp-b');

    const index = await competitionService.getCompetitionsIndex();
    expect(index.competitions).toEqual([]);
    expect(index.activeCompetitionId).toBeNull();
  });

  it('still recovers competitions with a session when the index is lost', async () => {
    await seed('comp-real', 5, 5);
    const competitions = await storageMock.getDirectoryHandle(ROOT, 'competitions');
    await storageMock.getDirectoryHandle(competitions, 'comp-ghost', { create: true });

    const index = await competitionService.getCompetitionsIndex();
    expect(index.competitions.map((c) => [c.id, c.name])).toEqual([['comp-real', 'Name comp-real']]);
  });

  // Review of the clean-up change, 2026-12-23: a damaged session.json made the
  // whole competition vanish from the rebuilt index, so its photos could be
  // neither reached nor deleted.
  it('keeps a competition whose session is unreadable but whose files are there', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    await seed('comp-real', 5, 5);
    const all = await storageMock.getDirectoryHandle(ROOT, 'competitions');
    const torn = await storageMock.getDirectoryHandle(all, 'comp-torn', { create: true });
    const photos = await storageMock.getDirectoryHandle(torn, 'photos', { create: true });
    await storageMock.savePhotoFile(photos, 'photo-1', new File(['x'], 'photo-1'));
    // Only a route left, no photos at all.
    const routeOnly = await storageMock.getDirectoryHandle(all, 'comp-route', { create: true });
    const corridors = await storageMock.getDirectoryHandle(routeOnly, 'corridors', { create: true });
    await storageMock.writeJSON(corridors, 'session.json', { updatedAt: daysAgo(3) });
    // Folders without a single file are what a deletion leaves behind.
    const ghost = await storageMock.getDirectoryHandle(all, 'comp-ghost', { create: true });
    await storageMock.getDirectoryHandle(ghost, 'photos', { create: true });

    const index = await competitionService.getCompetitionsIndex();
    expect(index.competitions.map((c) => [c.id, c.name, c.photoCount]).sort()).toEqual([
      ['comp-real', 'Name comp-real', 0],
      ['comp-route', 'comp-route', 0],
      ['comp-torn', 'comp-torn', 1],
    ]);
    // The editor cannot open an unreadable one, so it must not become active.
    expect(index.activeCompetitionId).toBe('comp-real');
    expect(index.competitions.filter((c) => c.isActive).map((c) => c.id)).toEqual(['comp-real']);

    // And it can be got rid of, which is what frees the space.
    await competitionService.deleteCompetition('comp-torn');
    expect(await storageMock.listDirectory(torn)).toEqual([]);
    expect(await storedIds()).not.toContain('comp-torn');
  });
});
