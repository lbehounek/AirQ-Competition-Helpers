/** Texts of the screens, in both languages, and the few formats they share. */
import type { ShellLocale } from '@airq/shared-shell/texts';
import cs from './cs.json';
import en from './en.json';

/** Dotted names of all texts, so that a mistyped one does not compile. */
type Keys<T> = { [K in keyof T & string]: T[K] extends string ? K : `${K}.${Keys<T[K]>}` }[keyof T & string];
export type DriveTextKey = Keys<typeof en> & Keys<typeof cs>;
export type DriveTexts = (key: DriveTextKey, values?: Record<string, string | number>) => string;

const TEXTS: Record<ShellLocale, object> = { cz: cs, en };
const LANGUAGE: Record<ShellLocale, string> = { cz: 'cs-CZ', en: 'en-GB' };

/** The texts of one language as a function; `{{name}}` in a text is filled in from `values`. */
export const driveTexts = (locale: ShellLocale): DriveTexts => (key, values = {}) => {
  const text = key.split('.').reduce<unknown>((level, part) => (level as Record<string, unknown>)[part], TEXTS[locale]) as string;
  return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name] ?? ''));
};

/**
 * When a backup was made, as short as it stays clear: `dnes 14:02` on the same day,
 * `28. 12. 14:05` otherwise, with the year only when it is another one.
 */
export function whenText(locale: ShellLocale, iso: string, now: Date = new Date()): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const language = LANGUAGE[locale];
  const time = new Intl.DateTimeFormat(language, { hour: 'numeric', minute: '2-digit' }).format(date);
  if (date.toDateString() === now.toDateString()) return driveTexts(locale)('when.today', { time });
  const sameYear = date.getFullYear() === now.getFullYear();
  const day = new Intl.DateTimeFormat(language, { day: 'numeric', month: locale === 'cz' ? 'numeric' : 'short', ...(sameYear ? {} : { year: 'numeric' }) }).format(date);
  return `${day} ${time}`;
}

/** A size people compare with what Drive shows: `64 MB`, `11,4 GB`. */
export function sizeText(locale: ShellLocale, bytes: number): string {
  const mb = bytes / 1024 / 1024;
  const [value, unit, digits] = mb >= 1000 ? [mb / 1024, 'GB', 1] : [mb, 'MB', mb < 10 ? 1 : 0];
  return `${new Intl.NumberFormat(LANGUAGE[locale], { maximumFractionDigits: digits }).format(Math.max(value, mb > 0 ? 0.1 : 0))} ${unit}`;
}

/** `24 z 64 MB`: two sizes in the unit of the bigger one, which is named once. */
export function progressSizes(locale: ShellLocale, done: number, total: number): { sent: string; total: string } {
  const whole = sizeText(locale, total);
  const [, unit] = whole.split(' ');
  const divisor = unit === 'GB' ? 1024 ** 3 : 1024 ** 2;
  const sent = new Intl.NumberFormat(LANGUAGE[locale], { maximumFractionDigits: unit === 'GB' || total < 10 * 1024 ** 2 ? 1 : 0 }).format(done / divisor);
  return { sent, total: whole };
}

/** Accounts of Google's own mail; every other address may belong to a company or a school. */
export const isPersonalAccount = (email: string): boolean => /@(gmail|googlemail)\.com$/i.test(email.trim());
