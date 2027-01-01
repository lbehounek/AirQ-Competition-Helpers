/**
 * 2027-01-01: with a full storage the editor could not store a photo it had just taken over
 * from the map. Deleted on the map then, the photo lost its only file, although it lay on a
 * sheet. The editor now shows a sign while it has something that is not stored.
 */
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { hasUnsavedEdits } from '@airq/shared-storage';
import { FakeBrowser, installLocks, type FakePage } from '../../../shared-storage/__tests__/support/fakeBrowser';
import { useCompetitionSystem } from '../hooks/useCompetitionSystem';
import { competitionService } from '../services/competitionService';
import { makeMapSide } from './support/mapSide';
import { OpfsLikeStorage, installBlobUrls, makeImageFile, openAllGates } from './support/opfsLikeStorage';
import { resetCompetitionServiceCaches } from './support/testHelpers';

let storage: OpfsLikeStorage;
vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
vi.mock('../contexts/I18nContext', () => ({ useI18n: () => ({ t: (key: string) => key }) }));

let tab: FakePage;
let uninstall = () => {};
beforeEach(() => {
  storage = new OpfsLikeStorage();
  installBlobUrls(storage);
  resetCompetitionServiceCaches(competitionService);
  tab = new FakeBrowser().open('editor');
  uninstall = installLocks(tab);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  openAllGates();
  uninstall();
  vi.restoreAllMocks();
});

/** The editor with a photo of the map on a sheet that could not be stored. */
async function withUnstoredPhoto() {
  const page = renderHook(() => useCompetitionSystem());
  await waitFor(() => expect(page.result.current.session).not.toBeNull());
  const editor = () => page.result.current;
  const id = editor().currentCompetition!.id;
  const map = makeMapSide(storage, id, editor);
  await act(async () => { await editor().flushPersistence(); });
  expect(await hasUnsavedEdits(id)).toBe(false);

  const fill = (isFull: boolean) => {
    storage.beforeWrite = (write) => {
      if (isFull && write.kind !== 'photo' && write.name === 'session.json' && !write.path.endsWith('/corridors')) throw new Error('full');
    };
  };
  fill(true);
  await map.put('pm-1', { flag: 'pick-track' });
  await act(async () => { await map.look(); await editor().flushPersistence(); });
  expect(editor().saveProblem?.sessionFailed).toBe(true);
  expect(editor().session!.sets.set1.photos.map(p => p.id)).toEqual(['pm-1']);
  return { page, editor, id, map, fill, hasFile: () => storage.hasPhoto(`/competitions/${id}/photos`, 'pm-1') };
}

it('deleted on the map, the photo keeps its file; once saving works the sign is gone', async () => {
  const { editor, id, map, fill, hasFile } = await withUnstoredPhoto();
  await act(async () => { await map.remove('pm-1'); });
  expect(hasFile()).toBe(true);
  // A try that fails again changes nothing.
  await act(async () => { await editor().retrySave(); });
  expect(await hasUnsavedEdits(id)).toBe(true);

  fill(false);
  await act(async () => { await editor().retrySave(); });
  expect(editor().saveProblem).toBeNull();
  await waitFor(async () => expect(await hasUnsavedEdits(id)).toBe(false));
  await act(async () => { await map.look(); await editor().flushPersistence(); });
  expect(editor().session!.sets.set1.photos.map(p => p.id)).toEqual(['pm-1']);
  expect(hasFile()).toBe(true);
});

it('the sign leaves with the editor: given up to another tab, or the page closed', async () => {
  const { page, id } = await withUnstoredPhoto();
  page.unmount();
  await waitFor(async () => expect(await hasUnsavedEdits(id)).toBe(false));
});

it('it is there from the edit until its save ends, and an older save does not hide it', async () => {
  const { editor, id, fill } = await withUnstoredPhoto();
  fill(false);
  await act(async () => { await editor().retrySave(); });
  const gates: Array<() => void> = [];
  storage.beforeWrite = (write) => (write.kind !== 'photo' && write.name === 'session.json' ? new Promise<void>(open => { gates.push(open); }) : undefined);
  act(() => { void editor().updateSetTitles({ set1: 'older' }); });
  await waitFor(() => expect(gates).toHaveLength(1));
  act(() => { void editor().addPhotosToCandidates([makeImageFile('x.jpg')]); });
  await waitFor(() => expect(editor().session!.candidates?.photos).toHaveLength(1));
  await act(async () => { gates[0](); await new Promise(done => setTimeout(done, 20)); });
  expect(await hasUnsavedEdits(id)).toBe(true);
  storage.beforeWrite = null;
  await act(async () => { gates.forEach(open => open()); await editor().flushPersistence(); });
  await waitFor(async () => expect(await hasUnsavedEdits(id)).toBe(false));
});
