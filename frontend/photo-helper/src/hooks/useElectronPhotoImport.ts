import { useCallback, useState, useSyncExternalStore } from 'react';
import {
  isElectronPhotoImportAvailable,
  openPhotosViaElectron,
} from '../utils/electronPhotoImport';
import type { RefusedFile } from '../photoImport/checkPhotoFiles';
import { useI18n } from '../contexts/I18nContext';

/**
 * Single owner of the click → Electron-dialog → File[] flow of every drop zone
 * (`usePhotoDropZone`).
 *
 * `importError` is only for the window itself: it did not open, or its folder
 * could not be remembered (disk full, EACCES; the photos are in). Files that
 * could not be read go to `onFiles` as `refused`, into the one message about
 * the import.
 */

// `isImporting` MUST be shared across every component that mounts this
// hook. PhotoGridSlotEmpty renders one hook instance per empty slot, so
// per-component state would let slot A's still-pending readPhotoFile
// reads race slot B's open-photos — main would clear `photoOpenAllowlist`
// and slot A's reads would silently land in `failures`. A module-level
// boolean exposed via useSyncExternalStore disables every dropzone the
// moment any one of them starts importing, restoring the documented
// "previous batch's reads always finish first" invariant.
let globalIsImporting = false;
const importingSubscribers = new Set<() => void>();

function setGlobalIsImporting(v: boolean): void {
  if (globalIsImporting === v) return;
  globalIsImporting = v;
  importingSubscribers.forEach(s => s());
}

function subscribeImporting(cb: () => void): () => void {
  importingSubscribers.add(cb);
  return () => { importingSubscribers.delete(cb); };
}

function getImportingSnapshot(): boolean {
  return globalIsImporting;
}

export function useElectronPhotoImport() {
  const { t } = useI18n();
  const [importError, setImportError] = useState<string | null>(null);
  // Subscribe to the module-level singleton so every dropzone re-renders
  // (and disables itself) when another instance starts importing.
  const isImporting = useSyncExternalStore(
    subscribeImporting,
    getImportingSnapshot,
    getImportingSnapshot,
  );

  const isAvailable = isElectronPhotoImportAvailable();

  const clearImportError = useCallback(() => setImportError(null), []);

  const pickPhotos = useCallback(
    async (onFiles: (files: File[], refused: RefusedFile[]) => void) => {
      // Read the live singleton, not the rendered snapshot — between
      // render and click the value can change without us re-rendering.
      if (!isAvailable || globalIsImporting) return;
      setImportError(null);
      setGlobalIsImporting(true);
      try {
        const { files, refused, workingDirPersistFailed } = await openPhotosViaElectron();
        if (workingDirPersistFailed) setImportError(t('upload.workingDirPersistFailed'));
        if (files.length > 0 || refused.length > 0) onFiles(files, refused);
      } catch (err) {
        // Reaches here only if openPhotosViaElectron itself rejects
        // (the IPC threw before returning a structured result — e.g.
        // `untrusted sender`, channel closed, mainWindow=null).
        console.error('[photo import] dialog failed:', err);
        setImportError(t('upload.electronDialogFailed'));
      } finally {
        setGlobalIsImporting(false);
      }
    },
    [isAvailable, t],
  );

  return { isAvailable, isImporting, importError, clearImportError, pickPhotos };
}
