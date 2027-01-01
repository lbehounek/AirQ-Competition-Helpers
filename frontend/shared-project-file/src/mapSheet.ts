/**
 * The map sheet of a competition: a sheet of paper laid on the map, to print that cut-out at
 * true scale. Stored in the session of the map and in the project file, read with the same
 * description in both, as the drawing is (`drawing.ts`).
 *
 * An app from before the sheet leaves the field behind like any field it does not know: the
 * course, the photos and the corridors open as they are, only the sheet is not there. So a
 * file with a sheet keeps the version of the format it would have without one.
 */
import { ShapeError, lose, newNotes, number, oneOf, optional, record, type TypeOf } from './shapes';

/** The sizes of paper and the ways to hold it. The map offers exactly these. */
export const SHEET_PAPERS = ['a4', 'a3'] as const;
export const SHEET_ORIENTATIONS = ['landscape', 'portrait'] as const;
/** The widest band along the edge that can be asked to stay free, in nautical miles. */
export const SHEET_MAX_MARGIN_NM = 10;

const stored = record({
  /** The middle of the printed map. */
  lng: number,
  lat: number,
  paper: oneOf(...SHEET_PAPERS),
  orientation: oneOf(...SHEET_ORIENTATIONS),
  /** 200000 for 1 : 200 000. */
  scale: number,
  /** How far from the edge the points of the course should stay; 0 for no such band. */
  marginNm: optional(number),
});

export type StoredMapSheet = Required<TypeOf<typeof stored>>;

/**
 * The sheet in `value`; throws `ShapeError` for one that cannot be used.
 *
 * Any whole scale from 1 : 10 000 to 1 : 1 000 000 is taken, not only those on offer today:
 * the geometry works for all of them, and a scale added later must not cost the user the
 * place of the sheet on a computer that was not updated yet. A nonsense band is put right
 * instead: it only comments on the course and is no reason to lose where the sheet lies.
 */
function read(value: unknown, path: string): StoredMapSheet {
  // Tolerant for the band only, which `record` then leaves out; everything else has to be right.
  const sheet = stored.read(value, path, newNotes(true));
  // Beyond 80° the cone of the chart is nowhere near the Earth, and no course is drawn there.
  if (Math.abs(sheet.lng) > 180) throw new ShapeError(`${path}.lng`, 'a longitude');
  if (Math.abs(sheet.lat) > 80) throw new ShapeError(`${path}.lat`, 'a latitude up to 80°');
  if (!Number.isInteger(sheet.scale) || sheet.scale < 10_000 || sheet.scale > 1_000_000) throw new ShapeError(`${path}.scale`, 'a scale from 10 000 to 1 000 000');
  return { ...sheet, marginNm: Math.min(SHEET_MAX_MARGIN_NM, Math.max(0, sheet.marginNm ?? 0)) };
}

/**
 * The sheet as a field of the map. One that cannot be used is left behind and noted, in a
 * file from outside as well, also when a newer version of the app wrote a paper this one does
 * not know: nothing else of the competition depends on the sheet, and the user lays a new
 * one in a moment.
 */
export const mapSheetField = optional<StoredMapSheet | undefined>({
  read(value, path, notes) {
    if (value === null) return undefined;
    try {
      return read(value, path);
    } catch (error) {
      if (!(error instanceof ShapeError)) throw error;
      lose(notes, error.path);
      return undefined;
    }
  },
  fields: stored.fields,
});

/** The sheet in `value` for the map that opens its own session, or null when there is none or it cannot be used. */
export function readMapSheet(value: unknown): StoredMapSheet | null {
  if (value === undefined || value === null) return null;
  try {
    return read(value, 'mapSheet');
  } catch (error) {
    if (error instanceof ShapeError) return null;
    throw error;
  }
}
