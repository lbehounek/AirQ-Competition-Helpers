/**
 * What the Windows app puts on every page as `window.electronAPI`. This is its only
 * description; until 2026-12-30 there were three, which contradicted each other.
 *
 * WHY nothing in it is optional: the pages and the bridge are packed into the same app,
 * so a page never meets an older one. On the web the whole object is missing.
 * `__tests__/bridge.test.ts` compares this file with `desktop/preload.js` and with the
 * handlers of `desktop/main.js`. A page may only rely on what is written here.
 *
 * Every call can reject: IPC failed, or the main process refused it. Only the text of an
 * error gets through, without its name.
 *
 * This package lies below `@airq/shared-storage`, which reads the bridge too.
 */
import type { CleanupCandidate, CompetitionMetadata, CompetitionsIndex, IndexRecovery, JsonReadResult } from '@airq/competitions';
import type { Discipline } from '@airq/shared-discipline';

/** The built tools, by the name of their folder: on the web and in the Windows app alike. */
export type ToolName = 'map-corridors' | 'photo-helper';

/** Settings the pages use. The main process keeps others in the same file. */
export type SettingName = 'locale' | 'mapboxToken' | 'mapyToken';

/** Files of the competitions. Paths come from the main process and are checked by it. */
export interface StorageBridge {
  init: () => Promise<{ rootPath: string; sessionsPath: string }>;
  ensureSessionDirs: (sessionId: string) => Promise<{ dirPath: string; photosPath: string }>;
  writeJSON: (dirPath: string, name: string, data: unknown) => Promise<void>;
  /** Null for a missing and for an unreadable file alike. */
  readJSON: <T>(dirPath: string, name: string) => Promise<T | null>;
  readJSONResult: <T>(dirPath: string, name: string) => Promise<JsonReadResult<T>>;
  savePhotoFile: (photosPath: string, photoId: string, base64Data: string, mimeType: string) => Promise<void>;
  getPhotoBlob: (photosPath: string, photoId: string) => Promise<{ base64: string; mimeType: string } | null>;
  deletePhotoFile: (photosPath: string, photoId: string) => Promise<void>;
  clearDirectory: (dirPath: string) => Promise<void>;
  deleteSessionDir: (sessionId: string) => Promise<void>;
  getDirectoryHandle: (parentPath: string, name: string, create: boolean) => Promise<string>;
  listDirectory: (dirPath: string) => Promise<Array<{ name: string; isDirectory: boolean }>>;
  /** `quota` is always null: a disk has no limit of its own. */
  getStorageStats: () => Promise<{ usage: number | null; quota: number | null }>;
}

/** The new competition, and whether its folder had to be left out. */
export type CreatedCompetition = CompetitionMetadata & {
  /** The chosen folder cannot be used; the competition exists without it. */
  workingDirRejected?: boolean;
};

/** The list of competitions. The main process is its only writer. */
export interface CompetitionsBridge {
  list: () => Promise<CompetitionsIndex>;
  /** The list with the last change and the number of photos read from disk. */
  library: () => Promise<CompetitionsIndex>;
  create: (name: string, workingDir: string | undefined, discipline: Discipline) => Promise<CreatedCompetition>;
  setActive: (id: string) => Promise<unknown>;
  setDiscipline: (id: string, discipline: Discipline) => Promise<unknown>;
  rename: (id: string, name: string) => Promise<unknown>;
  delete: (id: string) => Promise<unknown>;
  /** Resolves to false when the competition is not in the list any more. */
  reportSaved: (id: string, photoCount: number) => Promise<boolean>;
  cleanupCandidates: () => Promise<CleanupCandidate[]>;
  setWorkingDir: (id: string, workingDir: string) => Promise<unknown>;
  /** Null when there is none, or none that can be used. */
  getWorkingDir: (id: string) => Promise<string | null>;
  /** List a competition opened from a file; it becomes the active one. */
  addOpened: (entry: CompetitionMetadata) => Promise<unknown>;
  /** Take out a competition whose opening was not finished. */
  removeUnfinished: (id: string) => Promise<unknown>;
}

/** Answer to `startSave`, the native window for saving included. */
export type StartedSave =
  | { status: 'cancelled' }
  | { status: 'not-enough-space'; neededBytes: number; freeBytes: number | null }
  | { status: 'ready'; token: string; fileName: string };

/** Answer to `writePart`. Anything else that goes wrong rejects. */
export type WrittenPart =
  | { status: 'written' }
  | { status: 'not-enough-space'; neededBytes: number; freeBytes: number | null };

/** A whole competition in one file; see `desktop/lib/projectFiles.js`. */
export interface ProjectFileBridge {
  startSave: (name: string, size: number, competitionId: string) => Promise<StartedSave>;
  writePart: (token: string, bytes: Uint8Array) => Promise<WrittenPart>;
  finishSave: (token: string) => Promise<string>;
  abortSave: (token: string) => Promise<void>;
  startOpen: (competitionId: string | null) => Promise<{ canceled: true } | { canceled: false; token: string; name: string; size: number }>;
  readPart: (token: string, from: number, length: number) => Promise<Uint8Array>;
  closeOpened: (token: string) => Promise<void>;
  photoSize: (photosPath: string, photoId: string) => Promise<number>;
  readPhotoPart: (photosPath: string, photoId: string, from: number, length: number) => Promise<Uint8Array>;
  /** Free bytes on the disk with the competitions, or null when not known. */
  freeSpace: () => Promise<number | null>;
}

/** The sample competition, which only local builds contain. */
export interface SampleBridge {
  manifest: () => Promise<{ available: boolean; label?: string; files: Array<{ name: string; type: string }> }>;
  /** The content of one of its files as base64. */
  readFile: (name: string) => Promise<string>;
  isPending: (competitionId: string) => Promise<boolean>;
  clearPending: (competitionId: string) => Promise<void>;
}

/** The settings file of the Windows app (map keys, language) had to be repaired. */
export interface ConfigRecovery {
  /** False: there was no good copy, so the map keys have to be entered again. */
  restored: boolean;
  /** Name of the copy kept of the damaged file. */
  damagedCopy: string;
}

/** Repairs the user has to be told about. */
export interface RecoveryNotices {
  index?: IndexRecovery;
  config?: ConfigRecovery;
}

/** Answer of the native folder window; the path is validated by the main process. */
export type PickedDirectory =
  | { canceled: true }
  /** Chosen, but refused: a network or device path, or a folder that vanished. */
  | { canceled: false; error: 'invalid-path' }
  | { canceled: false; path: string };

/** What the clipboard held. A `reason` is a `RefusalReason` of the photo editor. */
export type ClipboardPhotos =
  /** Files copied in a file manager; each path may then be read by `readPhotoFile`. */
  | { kind: 'paths'; paths: string[]; rejected: Array<{ path: string; reason: string }> }
  /** A picture without a file, such as a screenshot. */
  | { kind: 'image'; name: string; mimeType: string; base64: string }
  | { kind: 'empty' };

/** The whole of `window.electronAPI`. */
/** One request to Google Drive, as a page hands it to the main process. */
export interface DriveGateRequest {
  method: string;
  url: string;
  /** Lower-case names. Never a token: the main process adds it. */
  headers: Record<string, string>;
  body?: string | Uint8Array;
}

/** Google's answer, or the news that there was none. */
export type DriveGateAnswer = { status: number; headers: Record<string, string>; body: Uint8Array } | { offline: true };

/** How a sign-in in the system browser ended. */
export type DriveSignInAnswer =
  | { status: 'signed-in'; remembered: boolean }
  | { status: 'cancelled' | 'denied' }
  | { status: 'failed'; kind: 'offline' | 'refused' | 'bad-answer' };

/**
 * Backup to Google Drive. The tokens stay in the main process; a page can only ask for
 * one of the requests on its list (desktop/lib/driveGate.js).
 */
export interface DriveBridge {
  /** `canRemember`: the system can keep a sign-in encrypted. */
  state: () => Promise<{ signedIn: boolean; remembered: boolean; canRemember: boolean }>;
  /** Opens the system browser and waits for it, five minutes at most. */
  signIn: (remember: boolean, locale: string) => Promise<DriveSignInAnswer>;
  cancelSignIn: () => Promise<void>;
  /** Forgets the sign-in on this computer. */
  signOut: () => Promise<void>;
  /** Ends the permission at Google; false when Google did not confirm. */
  disconnect: () => Promise<boolean>;
  request: (request: DriveGateRequest) => Promise<DriveGateAnswer>;
  /** The map or the editor asks the start page, which comes next, to open the backup. */
  askForBackup: () => Promise<void>;
  /** Whether a page has just asked; asking once forgets it. */
  takeBackupRequest: () => Promise<boolean>;
}

export interface ElectronBridge {
  isElectron: true;
  /** `process.platform`; `win32` in what we release. */
  platform: string;

  goHome: () => Promise<void>;
  /** The main process adds the discipline to the address, from its own list. */
  navigateToApp: (app: ToolName, competitionId?: string | null) => Promise<void>;
  /** Only addresses the main process allows are opened. */
  openExternal: (url: string) => Promise<void>;

  /** Settings are shared by all pages; `localStorage` is not, each app has its own. */
  getConfig: (key: SettingName) => Promise<string | undefined>;
  /** False when it could not be stored. */
  setConfig: (key: SettingName, value: string) => Promise<boolean>;
  setMenuLocale: (locale: string) => Promise<void>;
  openMapboxSettings: () => Promise<void>;
  openMapySettings: () => Promise<void>;
  /** Told when a Mapbox key was saved in its window. Returns what stops it. */
  onMapboxTokenSaved: (callback: () => void) => () => void;

  // Each native window for saving answers with the chosen path, or null when closed.
  /** Raw bytes of the PNG: base64 made big pictures too large for the main process. */
  saveMapImage: (imageData: Uint8Array, defaultDir?: string, fileName?: string) => Promise<string | null>;
  savePdf: (base64Data: string, fileName: string, defaultDir?: string) => Promise<string | null>;
  saveKml: (kmlText: string, fileName: string, defaultDir?: string, competitionId?: string) => Promise<string | null>;

  pickDirectory: (startIn: string | null, title: string) => Promise<PickedDirectory>;
  /**
   * Native window for choosing photos. `paths` may then be read by `readPhotoFile`;
   * `omitted` are the picked files above the limit of 200. Both empty when closed.
   */
  openPhotos: (defaultDir?: string) => Promise<{ paths: string[]; omitted: string[] }>;
  /** One allowed photo as base64, or the `RefusalReason` why it is not handed over. */
  readPhotoFile: (filePath: string) => Promise<{ name: string; mimeType: string; base64: string } | { refused: string }>;
  readClipboardPhotos: () => Promise<ClipboardPhotos>;
  /** Path of a picked or dropped file, '' when it has none. */
  getPathForFile: (file: File) => string;

  competitions: CompetitionsBridge;
  storage: StorageBridge;
  projectFile: ProjectFileBridge;
  drive: DriveBridge;
  sample: SampleBridge;
  recovery: {
    get: () => Promise<RecoveryNotices>;
    dismiss: (kind: keyof RecoveryNotices) => Promise<void>;
  };
}

declare global {
  interface Window {
    /** Only in the Windows app. */
    electronAPI?: ElectronBridge;
  }
}
