/**
 * `map-picks.json` is written by the map and, after opening a file, by this package.
 * Both have to write the same, so the same markers go through both here.
 */
import { fileURLToPath } from 'node:url';
import { MAP_PICKS_FILENAME, isMapPicksFile } from '@airq/shared-handoff';
import { describe, expect, it } from 'vitest';
import type { MapDocument } from '../src/documents';
import { mapDocumentFromSession } from '../src/mapDocument';
import { mapPicksFromDocument } from '../src/mapPicks';
import { newNotes } from '../src/shapes';
import { rally } from './support/competitions';

/** Where the map writes the file; another checkout can be compared through the variable. */
const WRITER = `${process.env.AIRQ_COMPARE_WITH ? `file://${process.env.AIRQ_COMPARE_WITH}/` : '../../'}map-corridors/src/handoff/mapPicksWriter.ts`;
const NOW = '2026-12-29T12:00:00.000Z';

const documentOf = (extra: object[] = []): MapDocument => {
  const { map, mapPicks } = rally();
  const session = { ...map, markers: [...(map!.markers as object[]), ...extra] };
  return mapDocumentFromSession(session, { picks: mapPicks, originalRoute: 'kept' }, newNotes(false));
};

describe('list of photos for the editor', () => {
  it('is what the map writes', async () => {
    // By a computed path: the type checker would otherwise check the whole app from here.
    const map = await import(/* @vite-ignore */ fileURLToPath(new URL(WRITER, import.meta.url)));
    const document = documentOf([
      { id: 'm5', lng: 1, lat: 2, name: 'img_2.jpg', photoId: 'p5', flag: 'pick-track', displayName: '' },
      { id: 'm6', lng: 1, lat: 2, name: 'IMG_2.JPG', photoId: 'p6', flag: 'pick-track', capturedAt: { lng: 1, lat: 2, timestamp: '2026-01-01T00:00:00' } },
      { id: 'm7', lng: 1, lat: 2, name: 'Ž.jpg', photoId: 'p7', flag: 'pick-turning', label: '12' },
      { id: 'm8', lng: 1, lat: 2, name: 'č.jpg', photoId: 'p8', label: 'F' },
    ]);
    const { picks, otherLabels, markerLabels } = mapPicksFromDocument(document, NOW);
    // The sheet comes from the saved file here and from the route there.
    expect(picks.map(({ set: _set, ...pick }) => pick)).toEqual(map.buildMapPicks(document.markers));
    // Exists since fix/correct-results; before it the map does not write these two.
    if (map.buildLabelsOutsidePicks) {
      expect({ otherLabels, markerLabels }).toEqual(map.buildLabelsOutsidePicks(document.markers));
    }
  });

  it('gives every letter in use, but none of a rejected photo', () => {
    const picks = mapPicksFromDocument(documentOf([{ id: 'm8', lng: 1, lat: 2, name: 'c.jpg', photoId: 'p8', label: 'F' }]), NOW);
    expect(isMapPicksFile(picks), MAP_PICKS_FILENAME).toBe(true);
    expect(picks.picks.map(({ photoId, label, set }) => [photoId.slice(0, 5), label, set])).toEqual([
      ['pm-22', undefined, 'set2'],
      ['pm-11', 'A', 'set1'],
    ]);
    expect(picks.otherLabels).toEqual({ p8: 'F' });
    expect(picks.markerLabels).toEqual(['E']);
  });
});
