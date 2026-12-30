/** What counts as work of the user in a stored map; `desktop` has the same rule and test. */
import { expect, it } from 'vitest';
import { MemoryDirectory, installOpfs } from '../../shared-storage/__tests__/support/inMemoryOpfs.ts';
import { wasCompetitionDeleted } from '../../shared-storage/src/competitionFolder.ts';
import { OPFSStorage } from '../../shared-storage/src/opfsStorage.ts';
import { isUntouchedCorridorsSession } from '../src/index.ts';

const untouched = { id: 'x', discipline: 'rally', geojson: null, markers: [], groundMarkers: [], noGpsPhotos: [] };
const draft = { version: 1, course: null, points: [{ id: 'a', at: [14, 50] }], legs: [], rules: null, dataVersion: null };

it('an unfinished drawing of a course is content, also when it is damaged', () => {
  expect(isUntouchedCorridorsSession(untouched)).toBe(true);
  expect(isUntouchedCorridorsSession({ ...untouched, drawingDraft: null })).toBe(true);
  expect(isUntouchedCorridorsSession({ ...untouched, drawingDraft: draft })).toBe(false);
  expect(isUntouchedCorridorsSession({ ...untouched, drawingDraft: 'damaged' })).toBe(false);
});

it('a competition the list lost is not taken for a deleted one when it holds only a draft', async () => {
  const root = new MemoryDirectory();
  const uninstall = installOpfs(async () => root);
  const storage = new OPFSStorage();
  const handles = await storage.init();
  await root.putText('competitions-index.json', JSON.stringify({ competitions: [] }));
  const isDeleted = async (session) => {
    await root.putText('competitions/comp-1/corridors/session.json', JSON.stringify(session));
    return wasCompetitionDeleted(storage, handles.root, 'comp-1');
  };
  expect(await isDeleted(untouched)).toBe(true);
  expect(await isDeleted({ ...untouched, drawingDraft: draft })).toBe(false);
  uninstall();
});
