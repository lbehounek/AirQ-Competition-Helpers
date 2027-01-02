/**
 * Names of the points of a course. They are stored as SP, TP n (or CP n) and FP in every
 * discipline: the computation of the course, photo names and older versions depend on it.
 * The rules of LAA ČR call the same points VBT, OB n and KBT, which is what a Czech user of
 * the ultralight discipline reads. Translated on the way in and on the way out, never stored.
 */
import type { Discipline } from './index';

/** Whether Czech ultralight screens and prints use the words of the rules. The owner may decide otherwise. */
const USES_LAA_WORDS = true;

/**
 * Whether the discipline flies by the rules of LAA ČR. Then people may write VBT, OB 4 and KBT
 * themselves, in any language of the app, and the advice of these rules applies.
 */
export const followsLaaRules = (discipline: Discipline): boolean => discipline === 'ul';

const LAA_ENDS: Readonly<Record<string, string>> = { SP: 'VBT', FP: 'KBT' };
const STORED_ENDS: Readonly<Record<string, string>> = { VBT: 'SP', KBT: 'FP' };

/**
 * The name to show for the stored one: "TP 4 (les)" is "OB 4 (les)", SP is VBT, FP is KBT.
 * Any other name, language or discipline is left as it is.
 */
export function shownPointName(stored: string, discipline: Discipline, language: 'cs' | 'en'): string {
  if (!USES_LAA_WORDS || discipline !== 'ul' || language !== 'cs') return stored;
  return LAA_ENDS[stored] ?? stored.replace(/^(?:TP|CP)(?=[\s\-_]?\d)/i, 'OB');
}

/**
 * The stored name for one written by the rules of LAA ČR: VBT is SP, "OB 4" is "TP 4", KBT
 * is FP. Whatever the case of the letters, because people type file names as they like.
 * Any other name is left as it is, "Obora 4" as well.
 */
export function storedPointName(written: string): string {
  const name = written.trim();
  return STORED_ENDS[name.toUpperCase()] ?? name.replace(/^OB(?=[\s\-_]*\d)/i, 'TP');
}

/**
 * The name of a photo with the words of LAA at its beginning replaced by the stored ones:
 * "ob4.jpg" is read as "TP4.jpg", "VBT - kostel.jpg" as "SP - kostel.jpg". For deciding which
 * point the photo is filed under; the photo keeps its own name.
 */
export const photoNameAsStored = (photoName: string): string =>
  photoName
    .replace(/^(\s*)OB(?=[\s_-]*\p{N})/iu, '$1TP')
    .replace(/^(\s*)(VBT|KBT)(?![\p{L}\p{N}])/iu, (_all, space: string, word: string) => `${space}${STORED_ENDS[word.toUpperCase()]}`);
