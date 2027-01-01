/** What counts as work of the user in a stored map; `desktop` has the same rule and test. */
import { expect, it } from 'vitest';
import { MemoryDirectory, installOpfs } from '../../shared-storage/__tests__/support/inMemoryOpfs.ts';
import { wasCompetitionDeleted } from '../../shared-storage/src/competitionFolder.ts';
import { OPFSStorage } from '../../shared-storage/src/opfsStorage.ts';
import { hasVariants, isUntouchedCorridorsSession, variantsChangedMs } from '../src/index.ts';

const untouched = { id: 'x', discipline: 'rally', geojson: null, markers: [], groundMarkers: [], noGpsPhotos: [] };
const draft = { version: 1, course: null, points: [{ id: 'a', at: [14, 50] }], legs: [], rules: null, dataVersion: null };

it('an unfinished drawing of a course is content, also when it is damaged', () => {
  expect(isUntouchedCorridorsSession(untouched)).toBe(true);
  expect(isUntouchedCorridorsSession({ ...untouched, drawingDraft: null })).toBe(true);
  expect(isUntouchedCorridorsSession({ ...untouched, drawingDraft: draft })).toBe(false);
  expect(isUntouchedCorridorsSession({ ...untouched, drawingDraft: 'damaged' })).toBe(false);
});

it('only an empty list of variants is no content, anything unexpected may be damaged work', () => {
  expect(hasVariants({ version: 1, open: null, variants: [] })).toBe(false);
  for (const raw of [{ variants: [{}] }, { variants: {} }, {}, [], null, 'x']) expect([raw, hasVariants(raw)]).toEqual([raw, true]);
});

it('the last change of variants is the latest one that says when', () => {
  const savedAt = ['2026-12-20T10:00:00.000Z', undefined, '2026-12-24T10:00:00.000Z', 'nonsense', '2026-12-22T10:00:00.000Z'];
  expect(variantsChangedMs({ variants: [...savedAt.map((at) => ({ savedAt: at })), null] })).toBe(Date.parse(savedAt[2]));
  for (const raw of [null, {}, { variants: [] }, { variants: 'x' }]) expect(variantsChangedMs(raw)).toBeNaN();
});

it('a competition the list lost is not taken for a deleted one when it holds only a draft', async () => {
  const root = new MemoryDirectory();
  const uninstall = installOpfs(async () => root);
  const storage = new OPFSStorage();
  const handles = await storage.init();
  await root.putText('competitions-index.json', JSON.stringify({ competitions: [] }));
  const isDeleted = async (session, variants) => {
    await root.putText('competitions/comp-1/corridors/session.json', JSON.stringify(session));
    if (variants) await root.putText('competitions/comp-1/corridors/variants.json', variants);
    return wasCompetitionDeleted(storage, handles.root, 'comp-1');
  };
  expect(await isDeleted(untouched)).toBe(true);
  expect(await isDeleted({ ...untouched, drawingDraft: draft })).toBe(false);
  // Nor when it holds only variants of a course. Of the last one deleted, an empty list stays.
  expect(await isDeleted(untouched, '{"version":1,"open":null,"variants":[]}')).toBe(true);
  expect(await isDeleted(untouched, '{"version":1,"open":null,"variants":[{}]}')).toBe(false);
  expect(await isDeleted(untouched, '{"damaged')).toBe(false);
  uninstall();
});
