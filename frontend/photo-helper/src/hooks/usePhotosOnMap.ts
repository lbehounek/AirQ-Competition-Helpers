import { useEffect, useMemo, useState } from 'react';
import { watchPageReturn } from '@airq/shared-shell';
import { getStorage, type DirectoryHandle } from '@airq/shared-storage';
import type { ApiPhotoSession } from '../types/api';
import { notInEditor, readUndecidedOnMap } from '../utils/photosOnMap';

/**
 * Ids of the photos that are on the map of this competition and not here, because nobody
 * has chosen them there yet. Read when the competition opens and each time the user comes
 * back to this page, for the map may be in another window.
 */
export function usePhotosOnMap(competitionDir: DirectoryHandle | null, session: ApiPhotoSession | null | undefined): string[] {
  // With the folder it was read from: after a switch of the competition the old list
  // must not be shown, not even for a moment.
  const [read, setRead] = useState<{ from: DirectoryHandle; ids: string[] } | null>(null);
  useEffect(() => {
    if (!competitionDir) return;
    let cancelled = false;
    const refresh = async () => {
      const ids = await readUndecidedOnMap(getStorage(), competitionDir);
      if (!cancelled) setRead({ from: competitionDir, ids });
    };
    void refresh();
    const stopWatching = watchPageReturn(() => void refresh());
    return () => {
      cancelled = true;
      stopWatching();
    };
  }, [competitionDir]);
  return useMemo(
    () => (session && read && read.from === competitionDir ? notInEditor(read.ids, session) : []),
    [session, read, competitionDir],
  );
}
