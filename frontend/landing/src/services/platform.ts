import type { Discipline } from '@airq/competitions'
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
  /** Leave for an app with the competition it should open. */
  openApp(app: AppName, competitionId: string, discipline: Discipline): Promise<void>
  /** The chosen language. The web knows it at once, the Windows app has to ask. */
  readLocale(): Locale | Promise<Locale>
  storeLocale(locale: Locale): Promise<void>
  /** Follow the language outside the page: the menu of the Windows app. */
  announceLocale?(locale: Locale): void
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
  async openApp(app, competitionId, discipline) {
    window.location.href = `/${app}/?${new URLSearchParams({ competitionId, discipline })}`
  },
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
