import type { ComponentProps } from 'react'
import { ShellBar } from '@airq/shared-shell'
import { track } from '@airq/shared-usage'
import { useI18n } from '../contexts/I18nContext'

type Props = Omit<ComponentProps<typeof ShellBar>, 'current' | 'locale' | 'onLocaleChange' | 'onHelp' | 'saveStatus'>

/** The shared bar as the start page uses it, with the language already wired. */
export function LandingBar(props: Props) {
  const { locale, setLocale } = useI18n()
  return (
    <ShellBar
      {...props}
      current="home"
      locale={locale}
      onLocaleChange={(next) => {
        setLocale(next)
        track('language_changed', { language: next })
      }}
    />
  )
}
