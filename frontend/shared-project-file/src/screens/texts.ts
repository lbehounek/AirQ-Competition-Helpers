/** Texts of the screens, in both languages. */
import type { ShellLocale } from '@airq/shared-shell/texts';
import cs from './cs.json';
import en from './en.json';

/** Dotted names of all texts, so that a mistyped one does not compile. */
type Keys<T> = { [K in keyof T & string]: T[K] extends string ? K : `${K}.${Keys<T[K]>}` }[keyof T & string];
export type ProjectTextKey = Keys<typeof en> & Keys<typeof cs>;
export type Texts = (key: ProjectTextKey, values?: Record<string, string | number>) => string;

const TEXTS: Record<ShellLocale, object> = { cz: cs, en };

/** The texts of one language as a function; `{{name}}` in a text is filled in from `values`. */
export const projectTexts = (locale: ShellLocale): Texts => (key, values = {}) => {
  const text = key.split('.').reduce<unknown>((level, part) => (level as Record<string, unknown>)[part], TEXTS[locale]) as string;
  return text.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(values[name] ?? ''));
};

const LANGUAGE: Record<ShellLocale, string> = { cz: 'cs-CZ', en: 'en-GB' };

/** A size people compare with what their system shows: `840 MB`, `2,5 GB`. */
export function sizeText(locale: ShellLocale, bytes: number): string {
  const mb = bytes / 1024 / 1024;
  const [value, unit, digits] = mb >= 1000 ? [mb / 1024, 'GB', 1] : [mb, 'MB', mb < 10 ? 1 : 0];
  // Never "0 MB": a competition without photos has a few kilobytes.
  return `${new Intl.NumberFormat(LANGUAGE[locale], { maximumFractionDigits: digits }).format(Math.max(value, 0.1))} ${unit}`;
}

/** A date with the time, because a competition is often saved several times a day. */
export function dateText(locale: ShellLocale, iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : new Intl.DateTimeFormat(LANGUAGE[locale], { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
