import type { DragPayload } from './dragPayload';

/**
 * What a drop on a cell will do: replace its photo, put the photo into a free cell, push
 * it in before or after the one here, nothing (from the other sheet), or add files.
 */
export type DropHint = 'replace' | 'place' | 'before' | 'after' | 'toEnd' | 'notHere' | 'files' | null;

/**
 * The hint for one cell of a sheet. `dragged` is null for files from outside the page.
 * It has to say the same as `dispatchSlotDrop` and the functions behind it do.
 */
export function dropHintFor(
  dragged: DragPayload | null, cell: { setKey: 'set1' | 'set2'; index: number; hasPhoto: boolean },
): DropHint {
  if (!dragged) return 'files';
  if (dragged.kind === 'tray') return cell.hasPhoto ? 'replace' : 'place';
  if (dragged.setKey !== cell.setKey) return 'notHere';
  if (dragged.index === cell.index) return null;
  if (!cell.hasPhoto) return 'toEnd';
  // The photo ends on this very place. Coming from the front, those between move back
  // by one, so it lands behind the one shown here.
  return dragged.index < cell.index ? 'after' : 'before';
}
