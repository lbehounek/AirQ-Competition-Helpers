import { useCallback } from 'react';
import { useDropzone, type DropEvent, type DropzoneRootProps } from 'react-dropzone';
import { PHOTO_INPUT_ACCEPT } from '@airq/shared-storage';
import { droppedFiles } from '../photoImport/droppedFiles';
import type { RefusedFile } from '../photoImport/checkPhotoFiles';
import { useElectronPhotoImport } from './useElectronPhotoImport';

/**
 * Where picked and dropped files go. `refused` are files the Windows app turned down
 * before the page got them; whoever takes the files has to pass them on to the message.
 */
export type OnPhotoFiles = (files: File[], refused?: RefusedFile[]) => void;

/** The files of a drop or of the file input; nothing while something is only dragged over. */
async function filesFromEvent(event: DropEvent): Promise<File[]> {
  if (Array.isArray(event)) return Promise.all(event.map((handle) => handle.getFile()));
  if ('dataTransfer' in event && event.dataTransfer) {
    return event.type === 'drop' ? droppedFiles(event.dataTransfer) : [];
  }
  return Array.from((event.target as HTMLInputElement | null)?.files ?? []);
}

/**
 * A place that takes photos by a drop or a click: the empty sheet, an empty slot,
 * "Add photos" and Candidates.
 *
 * It takes EVERY file and judges none. `accept`, `maxSize` and `maxFiles` of
 * react-dropzone are left out on purpose: they dropped files before anybody could
 * say so, and `maxFiles` threw the whole batch away over one photo too many (LPH-12,
 * UX-03, 2026-12-29). What cannot be added is decided and reported in one place, see
 * `photoImport/checkPhotoFiles.ts`.
 *
 * On Windows a click opens the native window, which starts in the competition's
 * folder. `clickOpens: false` leaves the click to a button that calls `open`.
 */
export function usePhotoDropZone(
  onFiles: OnPhotoFiles,
  { disabled = false, clickOpens = true }: { disabled?: boolean; clickOpens?: boolean } = {},
) {
  const { isAvailable, isImporting, importError, clearImportError, pickPhotos } = useElectronPhotoImport();
  const isDisabled = disabled || isImporting;

  const { getRootProps, getInputProps, isDragActive, open: openInput } = useDropzone({
    disabled: isDisabled,
    noClick: isAvailable || !clickOpens,
    // It would swallow drops beside the zones; `useDropAnywhere` takes them.
    preventDropOnDocument: false,
    getFilesFromEvent: filesFromEvent,
    onDrop: (files) => { if (files.length > 0) onFiles(files); },
  });

  /** Let the user choose files, in the native window where there is one. */
  const open = useCallback(() => {
    if (isDisabled) return;
    if (isAvailable) void pickPhotos(onFiles);
    else openInput();
  }, [isDisabled, isAvailable, pickPhotos, onFiles, openInput]);

  /** Props of the zone; the caller's own handlers run before those for files. */
  const getZoneProps = (props: DropzoneRootProps = {}) =>
    getRootProps(isAvailable && clickOpens ? { ...props, onClick: open } : props);

  return {
    getZoneProps,
    // Only a preset of the file window. It keeps an iPhone converting its photos to
    // JPG; a file of another type chosen anyway gets its reason in the message.
    getInputProps: () => getInputProps({ accept: PHOTO_INPUT_ACCEPT }),
    isDragActive,
    open,
    isImporting,
    importError,
    clearImportError,
  };
}
