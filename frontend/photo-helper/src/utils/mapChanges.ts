/**
 * What a sync from the map changed on the sheets, compared with what the user has seen.
 *
 * WHY: labels follow the order of the sheets or take the letters that are left, so a
 * photo the map adds can turn FP into TP3 somewhere else. Reading the map again right
 * before the PDF then printed sheets nobody had looked at (second review of 2026-12-29).
 *
 * Pure bookkeeping. `useMapChanges` feeds it, `MapChangesNotice` shows it.
 */
import { computeSheetLabels, isMapPhoto, type SheetLabelsInput } from './sheetLabels';

/** Where a photo is printed and with which label. */
export interface PrintedPlace {
  set: 'set1' | 'set2';
  label: string;
}

interface PrintedPhoto extends PrintedPlace {
  filename: string;
  /**
   * The label is the letter the map gave this very photo. It belongs to the photo and
   * not to its place, so its change needs no confirmation.
   */
  ownLetter: boolean;
}

/** Every photo of the printed sheets, by id. */
export type PrintedSheets = ReadonlyMap<string, PrintedPhoto>;

/** The sheets as the PDF would have them; precision without the second one. */
export function printedSheets(input: SheetLabelsInput): PrintedSheets {
  const labels = computeSheetLabels(input);
  const sheets = new Map<string, PrintedPhoto>();
  for (const set of input.isPrecision ? ['set1'] as const : ['set1', 'set2'] as const) {
    input[set].photos.forEach((photo, i) => sheets.set(photo.id, {
      set, label: labels[set][i] ?? '', filename: photo.filename, ownLetter: labels.usesMapLetters && isMapPhoto(photo),
    }));
  }
  return sheets;
}

/** What the user saw last of a photo that a sync has touched since. */
interface Seen {
  before: PrintedPlace | null;
  filename: string;
  /** The sync took the photo off, so its absence is a change and not the user's edit. */
  takenOff: boolean;
}
/** Changes the user has not confirmed yet, by photo id. */
export type UnseenChanges = ReadonlyMap<string, Seen>;
export const NO_CHANGES: UnseenChanges = new Map();

/** One line of the message. `before` null = added, `after` null = taken off. */
export interface MapChange {
  photoId: string;
  filename: string;
  before: PrintedPlace | null;
  after: PrintedPlace | null;
}

/** Whether a photo that was at `before` is printed the same now. */
const looksTheSame = (before: PrintedPlace | null, now: PrintedPhoto | null): boolean =>
  before === null || now === null
    ? before === now
    : before.set === now.set && (now.ownLetter || before.label === now.label);

/**
 * Add what one write of the sync changed. A photo that already waits for a confirmation
 * keeps its older `before`: the user has not seen the state in between. The same
 * object when nothing printed has changed.
 */
export function addChanges(unseen: UnseenChanges, before: PrintedSheets, after: PrintedSheets): UnseenChanges {
  const next = new Map(unseen);
  let changed = false;
  for (const id of new Set([...before.keys(), ...after.keys()])) {
    const was = before.get(id) ?? null;
    const is = after.get(id) ?? null;
    if (looksTheSame(was, is)) continue;
    changed = true;
    next.set(id, {
      before: unseen.has(id) ? unseen.get(id)!.before : was && { set: was.set, label: was.label },
      filename: (is ?? was)!.filename,
      takenOff: is === null,
    });
  }
  return changed ? next : unseen;
}

/**
 * Whether both would be printed with the same photos and labels. A letter the map gave to
 * the photo itself does not count, and neither does the order when all have one.
 */
export const samePrinted = (a: PrintedSheets, b: PrintedSheets): boolean => addChanges(NO_CHANGES, a, b) === NO_CHANGES;

/** The change of one photo as the sheets are now, or null when there is none left. */
function changeOf(photoId: string, { before, filename, takenOff }: Seen, sheets: PrintedSheets): MapChange | null {
  const now = sheets.get(photoId) ?? null;
  // Gone, and not by the sync: the user removed it, so he knows.
  if (looksTheSame(before, now) || (now === null && !takenOff)) return null;
  return { photoId, filename: now?.filename ?? filename, before, after: now && { set: now.set, label: now.label } };
}

/**
 * Drop what no longer differs, for example because the user took the new photo off
 * again. It has to be dropped for good: compared again after the user's next edit, it
 * would present that edit as a change by the map. The same object when all still hold.
 */
export function dropSettled(unseen: UnseenChanges, sheets: PrintedSheets): UnseenChanges {
  const kept = [...unseen].filter(([id, seen]) => changeOf(id, seen, sheets));
  return kept.length === unseen.size ? unseen : new Map(kept);
}

/** Lines of the message: added, moved and taken off first, changed labels after them. */
export function listChanges(unseen: UnseenChanges, sheets: PrintedSheets): MapChange[] {
  const changes = [...unseen].flatMap(([id, seen]) => changeOf(id, seen, sheets) ?? []);
  const onlyLabel = (c: MapChange) => c.before?.set === c.after?.set;
  return [...changes.filter(c => !onlyLabel(c)), ...changes.filter(onlyLabel)];
}
