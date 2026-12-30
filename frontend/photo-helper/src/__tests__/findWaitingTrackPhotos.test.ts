import { describe, expect, it } from 'vitest';
import type { ApiPhoto } from '../types/api';
import { allWaitingTrack, findWaitingTrackPhotos } from '../utils/findWaitingTrackPhotos';
import { makeCanvasState } from './support/testHelpers';

// 2026-12-29: a track photo from the map that found no room went to Candidates, nothing
// said so, and the PDF was printed without it.

const photo = (id: string, extra: Partial<ApiPhoto> = {}): ApiPhoto =>
  ({ id, sessionId: 's', url: '', label: '', filename: `${id}.jpg`, canvasState: makeCanvasState(), ...extra });
const sheets = (set1: string[] = [], set2: string[] = []) =>
  ({ set1: { title: '', photos: set1.map(id => photo(id)) }, set2: { title: '', photos: set2.map(id => photo(id)) } });
const sent = (...ids: string[]) => ids.map(photoId => ({ photoId, sent: true }));
/** Ids per place. */
const found = (session: Parameters<typeof findWaitingTrackPhotos>[0], isPrecision = false) => {
  const { inTray, onTurningSheets, removed } = findWaitingTrackPhotos(session, isPrecision);
  return [inTray, onTurningSheets, removed].map(list => list.map(p => p.id));
};

describe('findWaitingTrackPhotos', () => {
  it('in Candidates: only track photos of the map the user did not put aside himself', () => {
    const candidates = {
      photos: [
        photo('pm-1', { flag: 'pick-track' }), photo('pm-2', { flag: 'pick-turning' }), photo('pm-3', { flag: 'pick' }),
        photo('own', { flag: 'pick-track' }), photo('pm-4', { flag: 'pick-track', keptOff: 'track' }),
        photo('pm-5', { flag: 'pick-track', keptOff: 'turningpoint' }),
      ],
    };
    expect(found({ mode: 'track', sets: sheets(), candidates })).toEqual([['pm-1', 'pm-5'], [], []]);
  });

  it.each(['track', 'turningpoint'] as const)('on a turning-point sheet and a track photo on the map, %s mode', (mode) => {
    const turning = sheets(['pm-1', 'pm-t', 'pm-unpicked', 'pm-both'], ['pm-2']);
    const track = sheets(['pm-both']);
    const session = {
      mode, sets: mode === 'track' ? track : turning, setsTrack: track, setsTurning: turning,
      mapNotMeasured: ['pm-t'], mapPicks: [...sent('pm-1', 'pm-2', 'pm-t', 'pm-both'), { photoId: 'pm-unpicked', sent: false }],
    };
    expect(found(session)).toEqual([[], ['pm-1', 'pm-2'], []]);
    expect(found(session, true)).toEqual([[], ['pm-1'], []]); // Precision does not print set 2.
  });

  it('removed as a turning point only', () => {
    const removedMapPhotos = [photo('pm-1', { keptOff: 'turningpoint' }), photo('pm-2', { keptOff: 'track' }), photo('pm-t', { keptOff: 'turningpoint' })];
    expect(found({ mode: 'track', sets: sheets(), removedMapPhotos, mapNotMeasured: ['pm-t'], mapPicks: sent('pm-1', 'pm-2', 'pm-t') }))
      .toEqual([[], [], ['pm-1']]);
  });

  // 2026-12-30: a photo whose picture could not be read was nowhere in the editor, and
  // the PDF was printed without it and without a question.
  it.each(['track', 'turningpoint'] as const)('sent by the map and nowhere here, %s mode', (mode) => {
    const named = (id: string) => ({ photoId: id, sent: true, filename: `${id}.JPG` });
    const session = {
      mode, sets: sheets(['pm-here']), setsTrack: sheets(['pm-track']), setsTurning: sheets([], ['pm-turning']),
      candidates: { photos: [photo('pm-tray', { flag: 'pick-track', keptOff: 'track' })] },
      removedMapPhotos: [photo('pm-removed', { keptOff: 'track' })],
      mapNotMeasured: ['pm-t'],
      mapPicks: [
        ...['pm-lost', 'pm-here', 'pm-track', 'pm-turning', 'pm-tray', 'pm-removed', 'pm-t'].map(named),
        { ...named('pm-unpicked'), sent: false },
        { photoId: 'pm-old', sent: true }, // Stored before the name was.
      ],
    };
    const waiting = findWaitingTrackPhotos(session, false);
    expect(waiting.unreadable).toEqual([{ id: 'pm-lost', filename: 'pm-lost.JPG' }, { id: 'pm-old', filename: 'pm-old' }]);
    expect(allWaitingTrack(waiting).map(p => p.id)).toEqual(expect.arrayContaining(['pm-lost', 'pm-old']));
  });

  it('before the first sync nobody knows', () => {
    expect(found({ mode: 'track', sets: sheets(), setsTurning: sheets(['pm-1']), removedMapPhotos: [photo('pm-2', { keptOff: 'turningpoint' })] }))
      .toEqual([[], [], []]);
  });
});
