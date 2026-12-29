import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import { locales, DEFAULT_LOCALE, SUPPORTED_LOCALES } from '../locales'
import type { Locale, Translation } from '../locales'
import { platform } from '../services/platform'

interface I18nContextType {
  locale: Locale
  setLocale: (locale: Locale) => void
  t: (key: string, params?: Record<string, string | number>) => string
  translations: Translation
}

const I18nContext = createContext<I18nContextType | undefined>(undefined)

/** The text under a dotted key, or undefined when there is none. */
const findText = (texts: unknown, key: string): string | undefined => {
  const found = key.split('.').reduce<unknown>(
    (level, part) => (level && typeof level === 'object' ? (level as Record<string, unknown>)[part] : undefined),
    texts,
  )
  return typeof found === 'string' ? found : undefined
}

const interpolate = (text: string, params?: Record<string, string | number>): string => {
  if (!params) return text
  return Object.keys(params).reduce((acc, key) => {
    return acc.replace(new RegExp(`\\{\\{${key}\\}\\}`, 'g'), () => String(params[key]))
  }, text)
}

/**
 * Texts in the chosen language. In the Windows app a text may have its own wording
 * under `desktop`, where "browser" and "tabs" mean nothing; a component asks for the
 * same key in both.
 */
export function I18nProvider({ children }: { children: ReactNode }) {
  const [stored] = useState(() => platform.readLocale())
  // Null only in the Windows app, until its settings answer.
  const [locale, setLocaleState] = useState<Locale | null>(typeof stored === 'string' ? stored : null)

  useEffect(() => {
    if (typeof stored !== 'string') void stored.then(setLocaleState)
  }, [stored])

  useEffect(() => {
    if (!locale) return
    try {
      document.documentElement.lang = locale === 'cz' ? 'cs' : 'en'
      document.title = locales[locale].app.documentTitle
    } catch {}
    platform.announceLocale?.(locale)
  }, [locale])

  // A few milliseconds of an empty page, instead of a flash of the wrong language.
  if (!locale) return null

  const translations = locales[locale]
  const setLocale = (next: Locale) => {
    const safe = SUPPORTED_LOCALES.some((l) => l.code === next) ? next : DEFAULT_LOCALE
    setLocaleState(safe)
    void platform.storeLocale(safe)
  }
  const t = (key: string, params?: Record<string, string | number>) => {
    const own = platform.isDesktop ? findText(translations.desktop, key) : undefined
    return interpolate(own ?? findText(translations, key) ?? key, params)
  }

  return (
    <I18nContext.Provider value={{ locale, setLocale, t, translations }}>
      {children}
    </I18nContext.Provider>
  )
}

export function useI18n(): I18nContextType {
  const ctx = useContext(I18nContext)
  if (!ctx) throw new Error('useI18n must be used within an I18nProvider')
  return ctx
}
