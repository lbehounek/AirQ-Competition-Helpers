// Augment the ElectronStorageAPI interface from @airq/shared-storage with the
// additional methods that this app consumes via window.electronAPI. The shared
// package only declares the storage subset; desktop preload.js exposes these extra
// methods (see frontend/desktop/preload.js for the source of truth). TypeScript
// interface merging combines this declaration with the one in shared-storage/types.ts
// so a single `window.electronAPI?.<method>` call compiles everywhere.

declare module '@airq/shared-storage' {
  interface ElectronCompetitionsAPI {
    list: () => Promise<{ competitions?: Array<{ id: string; name: string }> }>
    setWorkingDir?: (id: string, workingDir: string) => Promise<unknown>
    getWorkingDir?: (id: string) => Promise<string | null>
  }

  interface ElectronStorageAPI {
    goHome?: () => void
    navigateToApp?: (app: string, competitionId: string) => void
    openMapboxSettings?: () => void
    // Calls back after a Mapbox token was saved in the settings dialog, which is a
    // window of its own. Returns the function that stops it.
    onMapboxTokenSaved?: (callback: () => void) => () => void
    // Raw PNG bytes — binary IPC (base64 string transport was retired after
    // its 33% inflation pushed high-DPI captures over the main-process cap).
    saveMapImage?: (imageData: Uint8Array, defaultDir?: string, fileName?: string) => Promise<string | null>
    savePdf?: (base64: string, fileName: string, defaultDir?: string) => Promise<string | null>
    getConfig?: (key: string) => Promise<string | undefined>
    setConfig?: (key: string, value: string) => Promise<void>
    setMenuLocale?: (locale: string) => void
    // Disk path of a picked or dropped file, '' when it has none.
    getPathForFile?: (file: File) => string
    competitions?: ElectronCompetitionsAPI
  }
}

export {}
