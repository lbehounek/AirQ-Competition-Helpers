/**
 * What dropping something on a cell of a sheet does, and the words that say so before it.
 *
 * Both come from one function, so the hint cannot promise something else than what then
 * happens. On the middle of a photo the two change places; on its edge the dragged one gets
 * in between, when the sheet has a free place for it (2026-12-31).
 */
import { draggedIds, type DragPayload } from './dragPayload';

/** One change of a sheet by a drop. */
export type SheetDrop =
  | { do: 'swap'; photoId: string; withId: string }
  /** `at` = place among the photos of the sheet as they are now; their count = the end. */
  | { do: 'insert'; photoIds: readonly string[]; at: number };

/**
 * The hint over a cell: change places (`replace`: with an unplaced photo, so the one here
 * goes off the sheet), get in before or after, take the next free place, go to the end, no
 * room for all, or files from outside.
 */
export type DropHint = 'swap' | 'replace' | 'before' | 'after' | 'place' | 'toEnd' | 'noRoom' | 'files' | null;

/** The cell and the sheet it is on. */
export interface DropCell {
  index: number;
  /** Ids of the photos on the sheet, in order. */
  photos: readonly string[];
  /** How many photos the sheet may hold. */
  capacity: number;
}

/** Which part of a cell the mouse is over, from the left. */
export type DropSpot = 'leftEdge' | 'left' | 'right' | 'rightEdge';

/** Width of the edge that inserts. Large enough to be hit, the middle still the easiest. */
const EDGE = 0.28;

/** The part of the cell `rect` at `clientX`. The middle when the cell has no size yet. */
export function spotAt(clientX: number, rect: Pick<DOMRect, 'left' | 'width'>): DropSpot {
  const part = rect.width > 0 ? (clientX - rect.left) / rect.width : 0.4;
  if (part < EDGE) return 'leftEdge';
  if (part > 1 - EDGE) return 'rightEdge';
  return part < 0.5 ? 'left' : 'right';
}

const nothing = { hint: null, drop: null };

/** What a drop on `cell` would do. `dragged` is null for files from outside the page. */
export function planDrop(
  dragged: DragPayload | null, cell: DropCell, spot: DropSpot,
): { hint: DropHint; drop: SheetDrop | null } {
  if (!dragged) return { hint: 'files', drop: null };
  const { index, photos, capacity } = cell;
  const ids = draggedIds(dragged);
  const target = photos[index];
  const newcomers = ids.filter(id => !photos.includes(id)).length;
  // A change of the order always fits, also on a sheet that is over its limit: ten photos placed
  // upright are one too many lying (2027-01-01: only the edge that swaps worked there).
  const fits = newcomers === 0 || photos.length + newcomers <= capacity;

  if (target === undefined) {
    if (!fits) return { hint: 'noRoom', drop: null };
    // It is the last one already.
    if (ids.length === 1 && photos.at(-1) === ids[0]) return nothing;
    // Photos stand one behind the other, so it is only the first free cell where it stays.
    return { hint: newcomers > 0 && index === photos.length ? 'place' : 'toEnd', drop: { do: 'insert', photoIds: ids, at: photos.length } };
  }
  if (ids.includes(target)) return nothing;

  const isAfter = spot === 'rightEdge' || (ids.length > 1 && spot === 'right');
  const insert = { hint: isAfter ? 'after' as const : 'before' as const, drop: { do: 'insert' as const, photoIds: ids, at: isAfter ? index + 1 : index } };
  // Several photos have no single place to give in exchange, so they always get in between.
  if (ids.length > 1) return fits ? insert : { hint: 'noRoom', drop: null };

  const [photoId] = ids;
  const own = photos.indexOf(photoId);
  // Next to where it already is, getting in between would change nothing.
  const changes = own === -1 || (insert.drop.at !== own && insert.drop.at !== own + 1);
  if ((spot === 'leftEdge' || spot === 'rightEdge') && fits && changes) return insert;
  return { hint: dragged.kind === 'tray' ? 'replace' : 'swap', drop: { do: 'swap', photoId, withId: target } };
}
