/**
 * The cell an arrow key leads to in a grid of `count` photos in `columns`; null when there
 * is none, so that the page may scroll. Left and right go through the rows, like reading.
 */
export function cellByArrow(key: string, index: number, columns: number, count: number): number | null {
  const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -columns, ArrowDown: columns }[key];
  if (step === undefined) return null;
  const next = index + step;
  return next >= 0 && next < count ? next : null;
}
