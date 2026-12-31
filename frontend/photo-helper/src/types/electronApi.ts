/**
 * Type surface for the parts of the Electron preload bridge that the
 * photo-helper uses but `@airq/shared-storage` does not declare.
 *
 * `shared-storage` owns `ElectronStorageAPI` and declares
 * `window.electronAPI?: ElectronStorageAPI` globally, but it only models the
 * *storage* slice of the bridge (`isElectron` + `storage.*`). The desktop
 * preload (`frontend/desktop/preload.js`) exposes considerably more: the
 * native photo-open dialog, per-file reads, clipboard reads and the
 * competition index.
 *
 * WHY an augmentation rather than a second `declare global` block: two files
 * previously re-declared `Window.electronAPI` with their own narrower object
 * types (utils/electronPhotoImport.ts and utils/clipboardPaste.ts). Because
 * TypeScript merges `interface Window` but requires identically-named
 * properties to have identical types, those declarations collided with
 * shared-storage's (TS2717) and — worse — whichever one "won" hid the other's
 * members, so every access was an error once the package was actually
 * typechecked. Merging into `ElectronStorageAPI` itself keeps exactly one
 * declaration of `window.electronAPI` and lets every channel coexist.
 *
 * Every member is optional: the photo-helper also runs as a plain web build
 * where `window.electronAPI` is absent entirely, and older desktop builds may
 * predate individual channels. Call sites must feature-detect (`typeof x ===
 * 'function'`) before use — see `isElectronPhotoImportAvailable()` and
 * `isClipboardPasteAvailable()`.
 */

import type { Discipline } from '@airq/shared-discipline';
import type { CompetitionMetadata, CompetitionsIndex } from './competition';

declare module '@airq/shared-storage' {
  interface ElectronStorageAPI {
    /**
     * Native open dialog for photos. `paths` are what the user picked, each
     * allowlisted for a follow-up `readPhotoFile`; `omitted` are the picked files
     * above the limit of 200. Both empty on cancel. The number of free places is
     * not sent: the window used to cut the selection to it silently (LPH-12).
     */
    openPhotos?: (defaultDir?: string) => Promise<{ paths: string[]; omitted: string[] }>;

    /**
     * Read one allowlisted photo path back as base64, or the reason why the main
     * process does not hand it over (a `RefusalReason`). Rejects when the request
     * itself is not allowed.
     */
    readPhotoFile?: (
      filePath: string,
    ) => Promise<{ name: string; mimeType: string; base64: string } | { refused: string }>;

    /**
     * Resolve the OS clipboard. Discriminated on `kind` because the two
     * useful clipboard shapes need different renderer handling: `paths`
     * (copied from a file manager — needs per-path `readPhotoFile`) versus
     * `image` (an inline bitmap, already decodable). `reason` is a `RefusalReason`.
     */
    readClipboardPhotos?: () => Promise<
      | { kind: 'paths'; paths: string[]; rejected: Array<{ path: string; reason: string }> }
      | { kind: 'image'; name: string; mimeType: string; base64: string }
      | { kind: 'empty' }
    >;

    /**
     * The list of competitions, which only the main process writes. The editor asks
     * for these calls through `services/competitionsList.ts`; rename and the choice
     * of the discipline belong to the start page and stay out of this type.
     */
    competitions?: {
      list?: () => Promise<CompetitionsIndex>;
      create?: (name: string, workingDir?: string, discipline?: Discipline) => Promise<CompetitionMetadata>;
      setActive?: (id: string) => Promise<unknown>;
      /** Only to take back a competition the editor has just failed to create. */
      delete?: (id: string) => Promise<unknown>;
      /** Resolves to false when the competition is not in the list any more. */
      reportSaved?: (id: string, photoCount: number) => Promise<boolean>;
      getWorkingDir?: (id: string) => Promise<string | null>;
      setWorkingDir?: (id: string, dir: string) => Promise<unknown>;
    };

    /**
     * Save a generated PDF through the desktop save dialog. `base64Data` is the
     * raw PDF, `defaultDir` pre-points the dialog at the competition's working
     * folder. Resolves to the chosen path, or `null` if the user cancelled.
     *
     * Optional like every channel here: the web build has no bridge, and older
     * desktop builds predate it — hence the `typeof api.savePdf === 'function'`
     * feature-detect at the call site in `utils/pdfGeneratorImpl.ts`. Signature
     * verified against `frontend/desktop/preload.js`, and it matches the
     * declaration map-corridors already carries in its own `types/electron.d.ts`,
     * so the two apps agree on the channel.
     */
    savePdf?: (base64Data: string, fileName: string, defaultDir?: string) => Promise<string | null>;

    /**
     * Navigation channels, used by `AppApi`. Signatures verified against
     * `frontend/desktop/preload.js` (`go-home`, `navigate-to-app`).
     */
    goHome?: () => Promise<void>;
    navigateToApp?: (appName: string, competitionId?: string | null) => Promise<void>;

    /**
     * Renderer settings + native menu, used by `I18nContext`. `getConfig` /
     * `setConfig` persist in the Electron config store, which is shared across
     * every `app://` origin — that is how the launcher and both sub-apps agree
     * on one locale. `setMenuLocale` re-renders the native application menu.
     * Signatures verified against `frontend/desktop/preload.js`.
     */
    getConfig?: (key: string) => Promise<string | undefined>;
    setConfig?: (key: string, value: string) => Promise<boolean>;
    setMenuLocale?: (locale: string) => Promise<void>;
  }
}
