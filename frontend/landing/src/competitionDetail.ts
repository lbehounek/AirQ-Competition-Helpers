import { lastChangeMs, type CompetitionMetadata } from '@airq/competitions'
import type { Locale } from './locales'

/**
 * When a competition was changed and how many photos it has; an unreadable date is
 * left out. Tells apart competitions of the same name, of which there are many:
 * the old Windows start page offered "Soutěž" as the name of every new one.
 */
export function competitionDetail(
  t: (key: string, params?: Record<string, string | number>) => string,
  locale: Locale,
  competition: CompetitionMetadata,
): string {
  const changed = lastChangeMs(competition)
  const date = changed === null ? null : new Date(changed).toLocaleDateString(locale === 'cz' ? 'cs-CZ' : 'en-GB')
  return [
    ...(date ? [t('competition.changed', { date })] : []),
    t('competition.photos', { count: competition.photoCount }),
  ].join(' · ')
}
