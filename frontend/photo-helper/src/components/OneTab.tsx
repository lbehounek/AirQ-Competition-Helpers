import type { ReactNode } from 'react';
import { goToStart } from '@airq/shared-platform';
import { competitionTab } from '@airq/shared-storage';
import { TabGate } from '@airq/shared-shell';
import { useI18n } from '../contexts/I18nContext';

/** The editor, or why the competition cannot be edited in this tab (STO-09, 2026-12-29). */
export function OneTab({ children }: { children: ReactNode }) {
  const { locale } = useI18n();
  return <TabGate tab={competitionTab} locale={locale} onGoHome={() => void goToStart()}>{children}</TabGate>;
}
