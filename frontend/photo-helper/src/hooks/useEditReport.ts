import { useCallback, useLayoutEffect, useRef } from 'react';
import type { EditTool } from '@airq/shared-usage';
import type { ApiPhoto } from '../types/api';
import { editedTools, reportEdit } from '../usageReports';
import type { CanvasState } from '../utils/canvasStatePatch';

/**
 * Reports which tools were used on a photo, each once per photo while the editor
 * stays open. A slider commits many times and people go back and forth between
 * photos, so reporting every commit would only measure patience.
 *
 * Returns a stable `(photoId, delta)` to call for every commit. The id matters:
 * a commit held back by the debounce arrives after the user has moved on to the
 * next photo, and has to be compared with the state of the one it belongs to.
 */
export function useEditReport(photo: ApiPhoto): (photoId: string, delta: Partial<CanvasState>) => void {
  const seen = useRef(new Map<string, { state: Partial<CanvasState>; tools: Set<EditTool> }>());

  useLayoutEffect(() => {
    const tools = seen.current.get(photo.id)?.tools ?? new Set<EditTool>();
    seen.current.set(photo.id, { state: photo.canvasState, tools });
  }, [photo.id, photo.canvasState]);

  return useCallback((photoId, delta) => {
    const entry = seen.current.get(photoId);
    if (!entry) return;
    for (const tool of editedTools(entry.state, delta)) {
      if (entry.tools.has(tool)) continue;
      entry.tools.add(tool);
      reportEdit(tool);
    }
  }, []);
}
