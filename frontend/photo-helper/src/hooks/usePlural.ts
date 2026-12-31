import { useCallback } from 'react';
import { useI18n } from '../contexts/I18nContext';
import { pluralText } from '../utils/plural';

/** Texts with a number, in the language of the page: `plural('modal.photos', 3)`. See `pluralText`. */
export function usePlural(): (key: string, count: number, params?: Record<string, string | number>) => string {
  const { t, locale } = useI18n();
  return useCallback((key, count, params) => pluralText(t, locale, key, count, params), [t, locale]);
}
