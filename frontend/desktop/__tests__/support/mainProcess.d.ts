// Types of the parts other packages use; `landing` runs its page over this.
import type { ElectronStorageAPI } from '@airq/shared-storage';

export function startMainProcess(where: { userData: string; resourcesPath: string }): Promise<{
  invoke(channel: string, ...args: unknown[]): Promise<unknown>;
  user: {
    pickFolder: (options: { title?: string; defaultPath: string }) => Promise<{ canceled: boolean; filePaths: string[] }>;
    pickFile: (options: { defaultPath: string }) => Promise<{ canceled: boolean; filePaths: string[] }>;
    /** Without a path the user has cancelled. */
    saveFile: (options: { defaultPath: string }) => Promise<{ filePath?: string }>;
  };
  windows: { loaded: string[] }[];
  menuLabels(): string[];
  /** `window.electronAPI` as the real preload script makes it. */
  bridge(): ElectronStorageAPI;
}>;
