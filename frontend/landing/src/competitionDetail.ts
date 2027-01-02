import { isNewerDiscipline, lastChangeMs, withUlClass, type CompetitionMetadata } from '@airq/competitions'
import { shellText, type ShellLocale } from '@airq/shared-shell'

type Translate = (key: string, params?: Record<string, string | number>) => string

/** A date as people write it in the language of the page. */
export const dateText = (locale: ShellLocale, epochMs: number): string =>
  new Date(epochMs).toLocaleDateString(locale === 'cz' ? 'cs-CZ' : 'en-GB')

/** "Changed 1. 12. 2026"; empty when no date of the competition can be read. */
export function changedText(t: Translate, locale: ShellLocale, competition: CompetitionMetadata): string {
  const changed = lastChangeMs(competition)
  return changed === null ? '' : t('competition.changed', { date: dateText(locale, changed) })
}

/**
 * How many photos a competition has. Says so when they could not be counted or are
 * still being counted: the list itself does not know the photos, and its "0" next to
 * a Delete button would be a lie (2026-12-29).
 */
export function photosText(t: Translate, { photoCount, photosRead }: CompetitionMetadata): string {
  if (photosRead === undefined) return t('competition.photosReading')
  return photosRead ? t('competition.photos', { count: photoCount }) : t('competition.photosUnread')
}

/**
 * What has to be said about the discipline in a list: that a newer version of the app set it,
 * because such a competition does not open here, and the class of a competition of
 * ultralights ("UL · B, C"), because two of one day differ in nothing else. Empty for a rally
 * and precision flying, whose rows stay as they were.
 */
export function disciplineText(locale: ShellLocale, { discipline, ulClass }: CompetitionMetadata): string {
  if (isNewerDiscipline(discipline)) return shellText(locale, 'newerShort')
  return discipline === 'ul' ? withUlClass(shellText(locale, 'ul'), discipline, ulClass) : ''
}

/** The parts of one line about a competition, those that say something. */
const line = (...parts: string[]): string => parts.filter(Boolean).join(' · ')

/** The line of a competition in the list of the web: its discipline when that matters, and its last change. */
export const listDetail = (t: Translate, locale: ShellLocale, competition: CompetitionMetadata): string =>
  line(disciplineText(locale, competition), changedText(t, locale, competition))

/**
 * When a competition was changed and how many photos it has. Tells apart competitions
 * of the same name, of which there are many: the old Windows start page offered
 * "Soutěž" as the name of every new one.
 */
export const competitionDetail = (t: Translate, locale: ShellLocale, competition: CompetitionMetadata): string =>
  line(disciplineText(locale, competition), changedText(t, locale, competition), photosText(t, competition))
