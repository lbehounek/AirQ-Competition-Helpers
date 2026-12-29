import { useEffect } from 'react';
import { droppedFiles } from '../photoImport/droppedFiles';
import { useStableCallback } from './useStableCallback';

/** Whether files from the system are being dragged, and no zone of the page took them. */
const isStrayFileDrag = (event: DragEvent): boolean =>
  !event.defaultPrevented && !!event.dataTransfer?.types.includes('Files');

/**
 * Take files dropped outside every drop zone. They used to be ignored without a
 * word (2026-12-29); with no handler at all, the browser would open the dropped
 * photo INSTEAD of the editor.
 *
 * The listeners are on `window`, after everything in the page, so a zone that takes
 * the drop has already marked the event.
 */
export function useDropAnywhere(onFiles: (files: File[]) => void): void {
  const handleFiles = useStableCallback(onFiles);
  useEffect(() => {
    const onDragOver = (event: DragEvent) => {
      if (!isStrayFileDrag(event)) return;
      event.preventDefault(); // allows the drop
      event.dataTransfer!.dropEffect = 'copy';
    };
    const onDrop = async (event: DragEvent) => {
      if (!isStrayFileDrag(event)) return;
      event.preventDefault();
      const files = await droppedFiles(event.dataTransfer!);
      if (files.length > 0) handleFiles(files);
    };
    window.addEventListener('dragover', onDragOver);
    window.addEventListener('drop', onDrop);
    return () => {
      window.removeEventListener('dragover', onDragOver);
      window.removeEventListener('drop', onDrop);
    };
  }, [handleFiles]);
}
