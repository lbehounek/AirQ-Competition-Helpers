import { useEffect, useMemo, useRef } from 'react';
import { showUnsavedEdits } from '@airq/shared-storage';

/**
 * The sign that this page has edits which are not stored, for the map in another tab: it
 * keeps the files of all photos meanwhile, see `unsavedEdits` in shared-storage.
 *
 * `show` from an edit until `hide` after the save which includes it, so also for as long as
 * saving fails. It is hidden when the editor leaves the screen too: a tab that gave the
 * competition up can store nothing any more, and its sign would stay until it is closed.
 * Both functions keep their identity and may be called again and again.
 */
export function useUnsavedSign(): { show: (competitionId: string) => void; hide: () => void } {
  const shownRef = useRef<{ id: string; hide: () => void } | null>(null);
  const isMountedRef = useRef(false);
  const sign = useMemo(() => {
    const hide = () => {
      shownRef.current?.hide();
      shownRef.current = null;
    };
    const show = (id: string) => {
      if (!isMountedRef.current || shownRef.current?.id === id) return;
      hide();
      shownRef.current = { id, hide: showUnsavedEdits(id) };
    };
    return { show, hide };
  }, []);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      sign.hide();
    };
  }, [sign]);
  return sign;
}
