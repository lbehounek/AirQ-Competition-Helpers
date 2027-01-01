/**
 * The map next to a rendered `useCompetitionSystem`: what it stores for the editor, and the
 * editor's look at it, with the real sync. What the map does with a photo, it does the way
 * map-corridors does.
 */
import { MAP_PICKS_FILENAME, editorMayRestore, whereEditorHolds } from '@airq/shared-handoff';
import { hasUnsavedEdits, type DirectoryHandle } from '@airq/shared-storage';
import type { useCompetitionSystem } from '../../hooks/useCompetitionSystem';
import { syncMapPicksOnce } from '../../hooks/useMapPicksSync';
import type { ApiPhotoSession } from '../../types/api';
import { onAnySheet, removedAs } from '../../utils/mapWaiting';
import { removedMapPhotos } from '../../utils/mapSyncRules';
import { makeImageFile, type OpfsLikeStorage } from './opfsLikeStorage';

type Editor = ReturnType<typeof useCompetitionSystem>;
/** What the map says about one of its photos; without `flag` it has it and does not send it. */
export interface OnMap { flag?: 'pick-track' | 'pick-turning'; set?: 'set1' | 'set2' }

export function makeMapSide(storage: OpfsLikeStorage, competitionId: string, editor: () => Editor) {
  const dir = { path: `/competitions/${competitionId}` } as DirectoryHandle;
  const photosDir = { path: `${dir.path}/photos` } as DirectoryHandle;
  const photos = new Map<string, OnMap>();

  /** Store the session of the map and the list for the editor. */
  const store = async () => {
    const corridors = await storage.getDirectoryHandle(dir, 'corridors', { create: true });
    await storage.writeJSON(corridors, 'session.json', { markers: [...photos.keys()].map(id => ({ id, photoId: id })), noGpsPhotos: [] });
    await storage.writeJSON(dir, MAP_PICKS_FILENAME, {
      version: 1, updatedAt: '2026-12-29T00:00:00.000Z', otherLabels: {}, markerLabels: [],
      picks: [...photos].filter(([, p]) => p.flag).map(([photoId, p]) => ({ photoId, filename: `${photoId}.jpg`, ...p })),
    });
  };

  return {
    photos,
    /** Add a photo with its file, or change what the map wants with it. */
    async put(id: string, wish: OnMap) {
      if (!photos.has(id)) {
        await storage.getDirectoryHandle(dir, 'photos', { create: true });
        await storage.savePhotoFile(photosDir, id, makeImageFile(`${id}.jpg`));
      }
      photos.set(id, wish);
      await store();
    },
    /** Delete a photo. Its file goes too, unless the editor needs it: see `readEditorHolding` of the map. */
    async remove(id: string) {
      photos.delete(id);
      await store();
      if (await hasUnsavedEdits(competitionId)) return;
      const editorSession = await storage.readJSON<unknown>(dir, 'session.json');
      if (whereEditorHolds(editorSession, id) || editorMayRestore(editorSession, id)) return;
      await storage.deletePhotoFile(photosDir, id).catch(() => {});
    },
    /** The editor looks at the map, as when the user comes back to its window. */
    async look() {
      const now = editor();
      const session = now.getLiveCompetition()!.session as ApiPhotoSession;
      await syncMapPicksOnce(storage, dir, photosDir, {
        candidates: session.candidates?.photos ?? [],
        placedIds: new Set([...onAnySheet(session)].filter(id => id.startsWith('pm-'))),
        removedAs: new Map(removedMapPhotos(session).map(p => [p.id, removedAs(p)])),
        mode: session.mode,
        addCandidate: now.addExistingCandidate, importPick: now.importPickToSets, applyPicks: now.applyMapPicks,
        removeCandidate: now.dropUnsentCandidate, setCandidateFlag: now.setCandidateFlag, applyMapLabels: now.applyMapLabels,
      });
    },
  };
}
