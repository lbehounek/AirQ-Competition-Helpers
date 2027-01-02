/**
 * Order of photos by their file names, for where nothing else says it. On a turning-point
 * sheet the order is the label, so it decides what is printed.
 */
import { photoNameAsStored } from '@airq/shared-discipline';

/** By name as in a file manager, with numbers compared as numbers: `IMG_9` before `IMG_10`. */
export const byName = (a: string, b: string): number => a.localeCompare(b, undefined, { numeric: true });

/** A point at the beginning of a name: SP, FP, or TP (CP) with its number. */
const POINT = /^\s*(?:(SP)|(FP)|(?:TP|CP)[\s_-]*(\d+))(?![\p{L}\p{N}])/iu;

/** Where on the course the name puts the photo; one that names no point goes just before the finish. */
function placeOnCourse(name: string): number {
  const [found, start, finish, number] = POINT.exec(photoNameAsStored(name)) ?? [];
  if (!found) return Number.MAX_SAFE_INTEGER - 1;
  if (start) return -1;
  return finish ? Number.MAX_SAFE_INTEGER : Number(number);
}

/**
 * In the order of the course where the names say it: `vbt`, `ob1`, `ob2`, `kbt`, and the same
 * with SP, TP and FP. By the alphabet KBT comes first and would be printed as VBT. Only for
 * ultralights; the other disciplines keep the order by name.
 */
export const byPointInName = (a: string, b: string): number => placeOnCourse(a) - placeOnCourse(b) || byName(a, b);
