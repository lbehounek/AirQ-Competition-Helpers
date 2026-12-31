/**
 * Which photos are selected, as in a file manager: one by one, or a range from the last
 * one picked. Pure; `usePhotoSelection` holds the state.
 */
export interface Selection {
  ids: ReadonlySet<string>;
  /** Where a range begins: the last photo picked on its own. */
  anchor: string | null;
  /** What was selected before the range, so that the range can also get shorter again. */
  before: ReadonlySet<string>;
}

const NO_IDS: ReadonlySet<string> = new Set();
export const NOTHING_SELECTED: Selection = { ids: NO_IDS, anchor: null, before: NO_IDS };

/** Select a photo, or take it out. */
export function togglePhoto({ ids }: Selection, id: string): Selection {
  const next = new Set(ids);
  if (!next.delete(id)) next.add(id);
  return { ids: next, anchor: id, before: next };
}

/**
 * Select everything between the anchor and `to`. `groups` are the photos in the order they
 * are seen: the sheets together, the unplaced ones apart. A range from a sheet to the
 * unplaced ones would take all that lies between, which nobody means, so there it only
 * adds the one photo. `from` begins the range when nothing was picked yet.
 */
export function extendTo(
  selection: Selection, groups: ReadonlyArray<readonly string[]>, to: string, from: string = to,
): Selection {
  const anchor = selection.anchor ?? from;
  const group = groups.find(ids => ids.includes(to) && ids.includes(anchor));
  if (!group) return selection.ids.has(to) ? selection : togglePhoto(selection, to);
  const [first, last] = [group.indexOf(anchor), group.indexOf(to)].sort((a, b) => a - b);
  return { ids: new Set([...selection.before, ...group.slice(first, last + 1)]), anchor, before: selection.before };
}

/** The selection without photos that are not on screen any more; the same one when all are. */
export function onlyPresent(selection: Selection, present: ReadonlySet<string>): Selection {
  const keep = (ids: ReadonlySet<string>) => new Set([...ids].filter(id => present.has(id)));
  if ([...selection.ids].every(id => present.has(id)) && (!selection.anchor || present.has(selection.anchor))) return selection;
  return { ids: keep(selection.ids), anchor: null, before: keep(selection.ids) };
}
