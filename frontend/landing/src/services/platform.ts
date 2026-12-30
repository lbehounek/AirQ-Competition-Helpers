import { pickOnWindows, windowsBridge, type PickedFile } from '@airq/shared-project-file'
import type { ElectronBridge } from '@airq/shared-platform'
import { electronStorage, opfsStorage, type SafeReadStorage } from '@airq/shared-storage'
import { DesktopStorage } from './desktopStorage'
import { landingStorage } from './landingStorage'
import type { StartPageStorage } from './startPageStorage'

/** Outcome of the native folder window. Only `canceled` needs no word to the user. */
export type FolderPick =
  | { status: 'picked'; path: string }
  | { status: 'canceled' }
  /** Chosen, but it cannot be used: a network or system path. */
  | { status: 'rejected' }
  /** The window could not be opened. */
  | { status: 'failed' }

/** Everything in which the start page differs between the web and the Windows app. */
export interface Platform {
  isDesktop: boolean
  storage: StartPageStorage
  /** The files of the competitions, for saving one to a file and opening it. */
  files: SafeReadStorage
  /**
   * Ask for a saved competition with the native window, which starts in the folder of
   * `competitionId`. Null when the user closed it. Missing on the web, where a file input
   * has to be clicked.
   */
  pickProjectFile?(competitionId: string | null): Promise<PickedFile | null>
  /** Ask for the project folder; missing on the web, where folders have no path. */
  pickFolder?(startIn: string | null, title: string): Promise<FolderPick>
}

const web: Platform = {
  isDesktop: false,
  storage: landingStorage,
  files: opfsStorage,
}

/** The Windows app, over the bridge its preload script puts on the page. */
const desktop = (api: ElectronBridge): Platform => ({
  isDesktop: true,
  storage: new DesktopStorage(api),
  files: electronStorage,
  pickProjectFile: async (competitionId) => pickOnWindows(windowsBridge()!, competitionId),
  async pickFolder(startIn, title) {
    try {
      const picked = await api.pickDirectory(startIn, title)
      if (picked.canceled) return { status: 'canceled' }
      if ('path' in picked && picked.path) return { status: 'picked', path: picked.path }
      return { status: 'error' in picked && picked.error === 'invalid-path' ? 'rejected' : 'failed' }
    } catch (e) {
      console.error('Failed to pick a folder:', e)
      return { status: 'failed' }
    }
  },
})

/** The one place that decides where the page runs. */
export const platform: Platform = window.electronAPI ? desktop(window.electronAPI) : web
