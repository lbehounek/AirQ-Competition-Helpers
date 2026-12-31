import type { ReactNode } from 'react'
import { competitionTab } from '@airq/shared-storage'
import { TabGate } from '@airq/shared-shell'
import { useI18n } from '../contexts/I18nContext'

/** The map, or why the competition cannot be edited in this tab (STO-09, 2026-12-29). */
export function OneTab({ children }: { children: ReactNode }) {
  const { locale } = useI18n()
  // Only the web can get here; the Windows app has one window.
  const goHome = () => { window.location.href = '/' }
  return <TabGate tab={competitionTab} locale={locale} onGoHome={goHome}>{children}</TabGate>
}
