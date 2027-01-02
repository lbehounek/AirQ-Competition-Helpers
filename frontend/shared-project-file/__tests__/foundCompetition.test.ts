/** A competition made of a map that was opened by its bare address (2027-01-02). */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SafeReadStorage } from '@airq/shared-storage';
import { foundCompetition } from '../src/index';
import { allFiles, BACKENDS, competitionFiles, watched, type Backend } from './support/backends';
import { drawn, precision, store } from './support/competitions';
import { as, noLocks, OPENED_AT } from './support/results';

describe.each(BACKENDS)('a map without a competition on $name', ({ create }) => {
  let backend: Backend;
  let storage: SafeReadStorage;
  const session = { ...(drawn().map as Record<string, unknown>), id: 'session-7', markers: [], noGpsPhotos: [], mapSheet: undefined };
  const options = { fallbackName: 'Nová soutěž', now: OPENED_AT, locks: noLocks };

  beforeEach(async () => {
    backend = create();
    storage = backend.storage;
    await store(storage, precision());
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });
  afterEach(() => { backend.dispose(); vi.restoreAllMocks(); });

  it('becomes one with its course, its draft and its KML', async () => {
    const { competition } = as(await foundCompetition(storage, { session, originalKml: { text: '<kml/>', expected: true }, discipline: 'precision' }, options), 'opened');
    expect(competition).toMatchObject({ name: 'Nová soutěž', discipline: 'precision', isActive: true, photoCount: 0 });
    const files = await competitionFiles(storage, competition.id);
    const map = files['corridors/session.json'] as Record<string, unknown>;
    const { geojson, drawing, drawingDraft } = JSON.parse(JSON.stringify(session));
    expect(map).toMatchObject({ id: competition.id, geojson, drawing, drawingDraft, originalKmlFile: 'original-kml.json' });
    expect(files['corridors/original-kml.json']).toEqual({ text: '<kml/>' });
    // The session of the editor makes it a competition; without it a clean-up would take it for a torso.
    expect(files['session.json']).toBeDefined();
  });

  it('says that a lost KML is lost, and expects none where there was none', async () => {
    for (const [expected, file] of [[true, 'original-kml.json'], [false, null]] as const) {
      const { competition } = as(await foundCompetition(storage, { session, originalKml: { text: null, expected }, discipline: 'rally' }, options), 'opened');
      const files = await competitionFiles(storage, competition.id);
      expect((files['corridors/session.json'] as Record<string, unknown>).originalKmlFile).toBe(file);
      expect(files).not.toHaveProperty(['corridors/original-kml.json']);
    }
  });

  it('leaves nothing behind when the disk is full, and nothing it was made of changes', async () => {
    const before = await allFiles(storage);
    const full = watched(storage, (_step, method, args) => {
      if (method === 'writeJSON' && args[1] === 'session.json') throw new DOMException('full', 'QuotaExceededError');
    });
    const result = await foundCompetition(full, { session, originalKml: { text: null, expected: false }, discipline: 'rally' }, options);
    expect(result).toMatchObject({ status: 'not-enough-space', cleanedUp: true });
    const { 'opening-projects.json': _note, ...after } = await allFiles(storage);
    expect(after).toEqual(before);
  });
});
