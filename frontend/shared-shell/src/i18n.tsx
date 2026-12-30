/**
 * The language of an app: one provider for the start page, Photo Placement and Photo
 * Editor, which had a copy each until 2026-12-30. The dictionaries stay in the apps.
 *
 * Not in `index.ts`, so that who only needs the language does not load Material UI.
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { isWindowsApp } from '@airq/shared-platform';
import type { ShellLocale } from './texts';

/** The languages, by the codes that are stored. `cz` is not the ISO code, see `parseLocale`. */
export const SUPPORTED_LOCALES: ReadonlyArray<{ code: ShellLocale; name: string }> = [
  { code: 'cz', name: 'Čeština' },
  { code: 'en', name: 'English' },
];

export const DEFAULT_LOCALE: ShellLocale = 'cz';

/** Where the browser keeps the language, for all three apps together. */
const LOCALE_KEY = 'app-locale';

/** Fills `{{name}}` in a text from `params`; a text that does not exist is its key. */
export type Translate = (key: string, params?: Record<string, string | number>) => string;

export interface I18nContextType {
  locale: ShellLocale;
  /** Applies at once and is stored for the next page; an unknown code means Czech. */
  setLocale: (locale: ShellLocale) => void;
  /** Keeps its identity until the language changes, so it may be a dependency of a hook. */
  t: Translate;
}

/**
 * Hear of a language chosen in another tab, which stores it for all of them. The browser
 * does not tell the tab that stored it. In the Windows app there is one page at a time.
 */
function onStoredElsewhere(show: (locale: ShellLocale) => void): () => void {
  const listener = ({ key, newValue }: StorageEvent) => {
    // Null when the storage was cleared: no reason to change what the user is reading.
    if (key === LOCALE_KEY && newValue !== null && !isWindowsApp()) show(parseLocale(newValue));
  };
  window.addEventListener('storage', listener);
  return () => window.removeEventListener('storage', listener);
}

/** A stored code as the apps know it. `cs` is what older versions stored for Czech. */
const parseLocale = (stored: unknown): ShellLocale =>
  stored === 'cs' ? 'cz' : SUPPORTED_LOCALES.find((l) => l.code === stored)?.code ?? DEFAULT_LOCALE;

/**
 * The stored language. The browser knows it at once, the Windows app has to ask: its
 * settings are shared by the apps, `localStorage` is not. Never throws or rejects.
 */
function readLocale(): ShellLocale | Promise<ShellLocale> {
  const failed = (error: unknown) => {
    console.warn('Failed to load locale:', error);
    return DEFAULT_LOCALE;
  };
  try {
    const settings = window.electronAPI;
    if (settings?.getConfig) return settings.getConfig('locale').then(parseLocale).catch(failed);
    return parseLocale(window.localStorage.getItem(LOCALE_KEY));
  } catch (error) {
    return failed(error); // storage refused by the browser
  }
}

/**
 * Store the language for the next page. Never rejects: when it fails, this page is in the
 * chosen language and only the next one will not be.
 */
async function storeLocale(locale: ShellLocale): Promise<void> {
  try {
    const settings = window.electronAPI;
    if (!settings?.setConfig) window.localStorage.setItem(LOCALE_KEY, locale);
    // False when the settings file could not be written.
    else if (await settings.setConfig('locale', locale) === false) console.warn('The language was not stored');
  } catch (error) {
    console.warn('Failed to save locale:', error);
  }
}

/** The menu of the Windows app follows the language of the page. */
async function translateMenu(locale: ShellLocale): Promise<void> {
  try {
    await window.electronAPI?.setMenuLocale?.(locale);
  } catch (error) {
    console.warn('Failed to translate the menu:', error);
  }
}

/** The text under a dotted key, or undefined when there is none. */
function findText(texts: object, key: string): string | undefined {
  const found = key.split('.').reduce<unknown>(
    (level, part) => (level && typeof level === 'object' ? (level as Record<string, unknown>)[part] : undefined),
    texts,
  );
  return typeof found === 'string' ? found : undefined;
}

/** Fill in the values. By a function: `$&` in a plain replacement would be a command. */
const interpolate = (text: string, params: Record<string, string | number> = {}): string =>
  Object.keys(params).reduce((filled, name) => (
    filled.replace(new RegExp(`\\{\\{${name}\\}\\}`, 'g'), () => String(params[name]))), text);

/**
 * The provider and the hook of one app, over its texts in both languages.
 *
 * Two sections of a dictionary have a meaning here. `app.documentTitle` is the title of
 * the browser tab; an app without it sets the title itself. Under `desktop` a text may
 * have its own wording for the Windows app, where "browser" and "tabs" mean nothing; a
 * component asks for the same key in both.
 *
 * The first render is in the stored language. In the Windows app it is therefore empty for
 * the few milliseconds until the settings answer; Czech meanwhile was a flash of another
 * language, and a choice made in it was lost when the answer came.
 */
export function createI18n(dictionaries: Record<ShellLocale, object>) {
  const I18nContext = createContext<I18nContextType | undefined>(undefined);

  function I18nProvider({ children }: { children: ReactNode }) {
    const [stored] = useState(readLocale);
    // Null only while the settings of the Windows app are being asked.
    const [locale, setLocaleState] = useState<ShellLocale | null>(typeof stored === 'string' ? stored : null);

    useEffect(() => {
      if (typeof stored !== 'string') void stored.then(setLocaleState);
    }, [stored]);
    useEffect(() => onStoredElsewhere(setLocaleState), []);

    useEffect(() => {
      if (!locale) return;
      // Read by screen readers and by the browser's offer to translate the page.
      document.documentElement.lang = locale === 'cz' ? 'cs' : 'en';
      const title = findText(dictionaries[locale], 'app.documentTitle');
      if (title) document.title = title;
      void translateMenu(locale);
    }, [locale]);

    const setLocale = useCallback(async (next: ShellLocale) => {
      const known = parseLocale(next);
      setLocaleState(known);
      await storeLocale(known);
    }, []);

    // Nearly every component uses `t`, often as a dependency of a hook.
    const t = useCallback<Translate>((key, params) => {
      const texts = dictionaries[locale ?? DEFAULT_LOCALE];
      const own = 'desktop' in texts && isWindowsApp() ? findText(texts.desktop as object, key) : undefined;
      return interpolate(own ?? findText(texts, key) ?? key, params);
    }, [locale]);

    const value = useMemo(() => (locale ? { locale, setLocale, t } : null), [locale, setLocale, t]);
    if (!value) return null;
    return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
  }

  /** The language and the texts, inside the provider only. */
  function useI18n(): I18nContextType {
    const context = useContext(I18nContext);
    if (!context) throw new Error('useI18n must be used within an I18nProvider');
    return context;
  }

  return { I18nProvider, useI18n };
}
