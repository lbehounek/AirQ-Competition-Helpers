// Types of the parts other packages use; `landing` and `photo-helper` run their
// pages over this. By path: this package has no dependencies of its own.
import type { ElectronBridge } from '../../../shared-platform/src/bridge';

export function startMainProcess(where: { userData: string; resourcesPath: string }): Promise<{
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  user: {
    pickFolder: (options: { title?: string; defaultPath: string }) => Promise<{ canceled: boolean; filePaths: string[] }>;
    pickFile: (options: { defaultPath: string }) => Promise<{ canceled: boolean; filePaths: string[] }>;
    /** Without a path the user has cancelled. */
    saveFile: (options: { defaultPath: string }) => Promise<{ filePath?: string }>;
  };
  windows: { loaded: string[] }[];
  copyFiles(paths: string[]): void;
  menuLabels(): string[];
  /** Everything the main process answers to. */
  channels(): string[];
  /** `window.electronAPI` as the real preload script makes it. */
  bridge(): ElectronBridge;
}>;

type Listener = (event: unknown, ...args: unknown[]) => void;
export function loadBridge(
  ipcRenderer: {
    invoke: (channel: string, ...args: unknown[]) => Promise<unknown>;
    on: (channel: string, listener: Listener) => void;
    removeListener: (channel: string, listener: Listener) => void;
  },
  webUtils?: { getPathForFile?: (file: File) => string },
): ElectronBridge;
