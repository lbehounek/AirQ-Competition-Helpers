import type { Discipline } from '@airq/competitions'
import { pickOnWindows, windowsBridge, type PickedFile } from '@airq/shared-project-file'
import type { ReplacedCompetition } from '@airq/shared-project-file/screens'
import { electronStorage, opfsStorage, type SafeReadStorage } from '@airq/shared-storage'
import { DEFAULT_LOCALE, SUPPORTED_LOCALES, type Locale } from '../locales'
import type { StartPageBridge } from '../types/electronApi'
import { DesktopStorage } from './desktopStorage'
import { landingStorage } from './landingStorage'
import type { StartPageStorage } from './startPageStorage'

/** Folders of the two apps, on the web and in the Windows app alike. */
export type AppName = 'map-corridors' | 'photo-helper'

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
  /** Leave for an app with the competition it should open. */
  openApp(app: AppName, competitionId: string, discipline: Discipline): Promise<void>
  /** The chosen language. The web knows it at once, the Windows app has to ask. */
  readLocale(): Locale | Promise<Locale>
  storeLocale(locale: Locale): Promise<void>
  /** Follow the language outside the page: the menu of the Windows app. */
  announceLocale?(locale: Locale): void
  /**
   * Ask for a saved competition with the native window, which starts in the folder of
   * `competitionId`. Null when the user closed it. Missing on the web, where a file input
   * has to be clicked.
   */
  pickProjectFile?(competitionId: string | null): Promise<PickedFile | null>
  /**
   * The open competition, whose place one opened from a file takes. Missing in the
   * Windows app: it keeps a library, so nothing is replaced there.
   */
  replacement?(competition: { id: string; name: string }): ReplacedCompetition
  /** Ask for the project folder; missing on the web, where folders have no path. */
  pickFolder?(startIn: string | null, title: string): Promise<FolderPick>
}

const LOCALE_KEY = 'app-locale'

/** A stored language as the page knows it. `cs` is what older versions stored for Czech. */
const parseLocale = (stored: unknown): Locale =>
  stored === 'cs' ? 'cz' : (SUPPORTED_LOCALES.find((l) => l.code === stored)?.code ?? DEFAULT_LOCALE)

const web: Platform = {
  isDesktop: false,
  storage: landingStorage,
  files: opfsStorage,
  async openApp(app, competitionId, discipline) {
    window.location.href = `/${app}/?${new URLSearchParams({ competitionId, discipline })}`
  },
  replacement: ({ id, name }) => ({
    id,
    name,
    readState: () => landingStorage.readState(id),
    remove: (agreed) => landingStorage.deleteUnchanged(id, agreed),
  }),
  readLocale() {
    try {
      return parseLocale(window.localStorage.getItem(LOCALE_KEY))
    } catch {
      return DEFAULT_LOCALE // storage refused by the browser
    }
  },
  async storeLocale(locale) {
    try {
      window.localStorage.setItem(LOCALE_KEY, locale)
    } catch {
      // The page is in the chosen language; only the next visit will not be.
    }
  },
}

/** The Windows app, over the bridge its preload script puts on the page. */
const desktop = (api: StartPageBridge): Platform => ({
  isDesktop: true,
  storage: new DesktopStorage(api),
  files: electronStorage,
  pickProjectFile: async (competitionId) => pickOnWindows(windowsBridge()!, competitionId),
  // The main process adds the discipline to the address, from its own list.
  openApp: (app, competitionId) => api.navigateToApp(app, competitionId),
  // Settings and not localStorage, which every `app://` page has for itself.
  async readLocale() {
    try {
      return parseLocale(await api.getConfig('locale'))
    } catch (e) {
      console.error('Failed to read the language:', e)
      return DEFAULT_LOCALE
    }
  },
  async storeLocale(locale) {
    try {
      if (!(await api.setConfig('locale', locale))) console.error('The language was not stored')
    } catch (e) {
      console.error('Failed to store the language:', e)
    }
  },
  announceLocale(locale) {
    api.setMenuLocale(locale).catch((e: unknown) => console.error('Failed to translate the menu:', e))
  },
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
export const platform: Platform = window.electronAPI ? desktop(window.electronAPI as StartPageBridge) : web
