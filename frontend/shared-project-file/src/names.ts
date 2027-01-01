/** Names a person sees: of a competition in the list, and of the file it is saved to. */
import { MAX_NAME_LENGTH } from '@airq/competitions';

/** Shorten a text without cutting a character (an emoji, for one) in half. */
export function cut(value: string, length: number): string {
  let result = '';
  for (const character of value) {
    if (result.length + character.length > length) break;
    result += character;
  }
  return result.trim();
}

const sameName = (name: string): string => name.trim().normalize('NFC').toLocaleLowerCase();

/**
 * `name` as the list may show it, with "(2)", "(3)"… when it is taken. The addition
 * always fits into `longest`, which is that of a competition when left out.
 */
export function uniqueName(name: string, taken: readonly string[], fallback: string, longest: number = MAX_NAME_LENGTH): string {
  const used = new Set(taken.map(sameName));
  const wanted = cut(name.trim(), longest) || fallback;
  if (!used.has(sameName(wanted))) return wanted;
  // "Závod (2)" opened again becomes "Závod (3)", not "Závod (2) (2)".
  const base = wanted.replace(/\s*\(\d{1,4}\)$/, '') || wanted;
  for (let n = 2; ; n++) {
    const suffix = ` (${n})`;
    const candidate = cut(base, longest - suffix.length) + suffix;
    if (!used.has(sameName(candidate))) return candidate;
  }
}

/** Characters no Windows file name can have; macOS and Linux forbid only the slash. */
const FORBIDDEN_IN_FILES = /[<>:"/\\|?*\u0000-\u001f\u007f]+/g;
/** Names Windows gives to devices, whatever follows the dot. */
const DEVICE_NAME = /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i;

/** Suggested file name, `<name> <date>.zip`, valid on Windows, macOS and Linux. */
export function projectFileName(name: string, savedAt: Date): string {
  const two = (value: number) => String(value).padStart(2, '0');
  const date = `${savedAt.getFullYear()}-${two(savedAt.getMonth() + 1)}-${two(savedAt.getDate())}`;
  const safe = name.replace(FORBIDDEN_IN_FILES, '-').replace(/^[\s.-]+|[\s.-]+$/g, '');
  // A device name is refused only as the whole name, but older programs are stricter.
  const base = DEVICE_NAME.test(safe) ? `_${safe}` : safe;
  return `${cut(base, 100)} ${date}.zip`.trim();
}
