/**
 * Undo next to a map that lets photos go (review of 2026-12-31). A photo placed from
 * Candidates, un-picked or deleted on the map, and then Ctrl+Z: it went back to Candidates
 * as one that had never been on a sheet, and at the next look at the map it was gone
 * without a word, with the last copy of its file.
 *
 * Real hook, service and sync on `OpfsLikeStorage`; the map is `support/mapSide`.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useCompetitionSystem } from '../hooks/useCompetitionSystem';
import { competitionService } from '../services/competitionService';
import type { ApiPhotoSession } from '../types/api';
import { allWaitingTrack, findWaitingTrackPhotos } from '../utils/findWaitingTrackPhotos';
import { onAnySheet } from '../utils/mapWaiting';
import { makeMapSide } from './support/mapSide';
import { OpfsLikeStorage, installBlobUrls, openAllGates } from './support/opfsLikeStorage';
import { makeCanvasState, resetCompetitionServiceCaches } from './support/testHelpers';

let storage: OpfsLikeStorage;
vi.mock('@airq/shared-storage', async () => ({
  ...(await vi.importActual<typeof import('@airq/shared-storage')>('@airq/shared-storage')),
  initStorage: vi.fn(async () => storage),
  getStorage: vi.fn(() => storage),
}));
vi.mock('../contexts/I18nContext', () => ({ useI18n: () => ({ t: (key: string) => key }) }));
vi.setConfig({ testTimeout: 60_000 });

beforeEach(() => {
  storage = new OpfsLikeStorage();
  installBlobUrls(storage);
  resetCompetitionServiceCaches(competitionService);
});
afterEach(() => { openAllGates(); vi.restoreAllMocks(); });

const IDS = ['pm-0', 'pm-1', 'pm-2', 'pm-3'];
type Mode = ApiPhotoSession['mode'];

/** The editor with four photos of the map waiting in Candidates, after its first look at it. */
async function open(mode: Mode) {
  const { result } = renderHook(() => useCompetitionSystem());
  await waitFor(() => { expect(result.current.session).not.toBeNull(); expect(result.current.loading).toBe(false); }, { timeout: 15_000 });
  const competitionId = result.current.currentCompetition!.id;
  const map = makeMapSide(storage, competitionId, () => result.current);
  const flag = mode === 'track' ? 'pick-track' as const : 'pick-turning' as const;
  if (mode !== 'track') await act(async () => { await result.current.updateSessionMode(mode); });
  for (const id of IDS) {
    await map.put(id, { flag });
    await act(async () => { await result.current.addExistingCandidate({
      id, sessionId: '', filename: `${id}.jpg`, label: '', url: `blob:map/${id}`, canvasState: makeCanvasState(), flag,
    }); });
  }
  /** Do it and wait until it is stored. */
  const run = (what: (editor: typeof result.current) => unknown) => act(async () => {
    await what(result.current);
    await result.current.flushPersistence();
  });
  const look = () => run(() => map.look());
  await look();
  const session = () => result.current.session!;
  return {
    map, run, look, session,
    undo: () => run(editor => { expect(editor.undo()).toBe(true); }),
    redo: () => run(editor => { expect(editor.redo()).toBe(true); }),
    tray: () => (session().candidates?.photos ?? []).map(p => p.id).sort(),
    placed: () => [...onAnySheet(session())].sort(),
    files: () => IDS.filter(id => storage.hasPhoto(`/competitions/${competitionId}/photos`, id)),
  };
}
type Opened = Awaited<ReturnType<typeof open>>;

const letGo: Array<[string, (map: Opened['map'], id: string) => Promise<void>]> = [
  ['un-picked', (map, id) => map.put(id, {})],
  ['deleted', (map, id) => map.remove(id)],
];
const everyCase = (['track', 'turningpoint'] as const).flatMap(mode => letGo.map(([how, action]) => [mode, how, action] as const));

describe('a placed photo the map has let go is not lost by an undo (2026-12-31)', () => {
  it.each(everyCase)('"Place on sheets" of a whole batch (%s, %s)', async (mode, _how, action) => {
    const { map, run, look, undo, redo, tray, placed, files } = await open(mode);
    await run(editor => editor.placeAllCandidates());
    expect(placed()).toEqual(IDS);
    await action(map, 'pm-1');
    await action(map, 'pm-2');
    await look();
    expect(placed()).toEqual(IDS);

    await undo();
    await look();
    expect(tray()).toEqual(IDS);
    expect(files()).toEqual(IDS);
    // The look changed nothing here, so it can all be made again, and taken back again.
    await redo();
    await look();
    expect(placed()).toEqual(IDS);
    await undo();
    await look();
    await look();
    expect(tray()).toEqual(IDS);
    expect(files()).toEqual(IDS);
  });

  it.each(everyCase)('several steps, the editor not knowing about the map yet (%s, %s)', async (mode, _how, action) => {
    const { map, run, look, undo, tray, files } = await open(mode);
    await run(editor => editor.moveToSheet(['pm-0'], 'set1'));
    await run(editor => editor.moveToSheet(['pm-1'], 'set1'));
    await run(editor => editor.updateSetTitle('set1', 'SP - TP4'));
    await action(map, 'pm-0');
    await action(map, 'pm-1');
    await undo();
    await undo();
    await undo();
    await look();
    expect(tray()).toEqual(IDS);
    expect(files()).toEqual(IDS);
  });

  it.each(everyCase)('sent to the sheets of the other kind (%s, %s)', async (mode, _how, action) => {
    const { map, run, look, undo, tray, placed, files } = await open(mode);
    await run(editor => editor.moveToOtherKind(['pm-3']));
    expect(placed()).toEqual(['pm-3']);
    await action(map, 'pm-3');
    await look();
    await undo();
    await look();
    expect(tray()).toEqual(IDS);
    expect(files()).toEqual(IDS);
  });

  it.each(everyCase)('several moved at once and photos that change places (%s, %s)', async (mode, _how, action) => {
    const { map, run, look, undo, redo, tray, placed, files } = await open(mode);
    await run(editor => editor.moveToSheet(['pm-0', 'pm-1'], 'set1'));
    // An unplaced photo takes the place of pm-0, then the two on the sheets change places.
    await run(editor => editor.dropOnSheet('set1', { do: 'swap', photoId: 'pm-2', withId: 'pm-0' }));
    await run(editor => editor.takeOffSheets(['pm-1']));
    await run(editor => editor.moveToSheet(['pm-0', 'pm-1', 'pm-3'], 'set2'));
    await run(editor => editor.swapTwo('pm-1', 'pm-2'));
    for (const id of IDS) await action(map, id);
    await look();
    expect(placed()).toEqual(IDS);
    for (let i = 0; i < 5; i++) {
      await undo();
      await look();
      expect([...tray(), ...placed()].sort()).toEqual(IDS);
    }
    expect(tray()).toEqual(IDS);
    for (let i = 0; i < 5; i++) await redo();
    await look();
    expect(placed()).toEqual(IDS);
    expect(files()).toEqual(IDS);
  });

  it('one that only ever waited still goes with the map', async () => {
    const { map, run, look, undo, tray } = await open('track');
    await run(editor => editor.moveToSheet(['pm-0'], 'set1'));
    await undo();
    await map.put('pm-3', {});
    await look();
    expect(tray()).toEqual(['pm-0', 'pm-1', 'pm-2']);
  });

  it('taken back while the map still sends them, they are asked about before the PDF as before', async () => {
    const { run, undo, session } = await open('track');
    const missing = () => allWaitingTrack(findWaitingTrackPhotos(session(), false)!).map(p => p.id).sort();
    const before = missing();
    expect(before).toHaveLength(4);
    await run(editor => editor.placeAllCandidates());
    await undo();
    expect(missing()).toEqual(before);
  });
});
