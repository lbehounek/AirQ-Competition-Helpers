import type { Translate } from '@airq/shared-shell/i18n';

/**
 * The forms a text can have. Czech uses `few` for 2 to 4. English never does, so its
 * dictionary has no such form; a test in shared-shell compares the two with that in mind.
 */
type PluralForm = 'one' | 'few' | 'other';

/**
 * The text of `key` in the form its number needs, with `{{count}}` filled in.
 *
 * WHY (2026-12-31): `t` only fills in values, so the screen said "4 fotek" and "Vykresluji
 * fotku 0 z 0". The texts live under `<key>.one`, `.few` and `.other`. The rules come from
 * the browser; Czech has a fourth form for fractions, which a count of photos never is.
 */
export function pluralText(
  t: Translate, locale: string, key: string, count: number, params: Record<string, string | number> = {},
): string {
  const form = new Intl.PluralRules(locale === 'cz' ? 'cs' : 'en').select(count);
  const known: PluralForm = form === 'one' || form === 'few' ? form : 'other';
  return t(`${key}.${known}`, { count, ...params });
}
