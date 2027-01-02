import { useMemo } from 'react';
import { useI18n } from '../contexts/I18nContext';
import { resolveDiscipline } from '../utils/parseDiscipline';
import { pointWordsOf, type PointWords } from '../utils/pointWords';

/** What points are called in this competition and in the language of the page. Of lasting identity. */
export function usePointWords(): PointWords {
  const { locale } = useI18n();
  // The discipline never changes while the page is open.
  return useMemo(() => pointWordsOf(resolveDiscipline(window.location.search), locale), [locale]);
}
