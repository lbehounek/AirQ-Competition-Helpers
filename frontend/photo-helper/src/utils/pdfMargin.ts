/**
 * The empty margin around every PDF page. Pure numbers, so it can be tested without a PDF.
 *
 * WHY: the photos reached to the very edge of the paper, where a common printer cannot
 * print, and it cut them (2026-12-31). The layout of a page stays as it was. Its content is
 * made smaller as one picture, so the shape of the photos, the gaps, the title and the
 * labels keep their proportions.
 */

/** 5 mm in points, rounded up so that not even a blurred edge gets closer. */
export const PDF_MARGIN_PT = 14.2;

/** Real size of A4 in points. The layouts count with 842 x 595. */
const A4_LONG_PT = 841.89;
const A4_SHORT_PT = 595.28;

/** A rectangle on the page, in points from its top left corner. */
export interface PageBox {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Size of the paper in this orientation. */
export const paperSize = (layout: 'landscape' | 'portrait') =>
  (layout === 'portrait' ? { width: A4_SHORT_PT, height: A4_LONG_PT } : { width: A4_LONG_PT, height: A4_SHORT_PT });

/**
 * One axis of the move into the margins. The free space left over is divided between the
 * two sides as it was before, so a title at the top stays at the top.
 * Returns the function for a coordinate.
 */
function moveAxis(start: number, end: number, paper: number, scale: number): (at: number) => number {
  const before = Math.max(0, start);
  const free = before + Math.max(0, paper - end);
  const left = paper - 2 * PDF_MARGIN_PT - scale * (end - start);
  const first = PDF_MARGIN_PT + left * (free > 0 ? before / free : 0.5);
  return at => first + scale * (at - start);
}

/**
 * The same boxes, made smaller together until none of them reaches into the margin.
 * One scale for both axes, or the photos would change their shape. It never enlarges.
 *
 * `grid` is the place of all cells, also the empty ones: a second sheet with two photos
 * must have them as large, and in the same place, as the first sheet with nine.
 */
export function moveIntoMargins<T extends PageBox>(boxes: readonly T[], grid: PageBox, layout: 'landscape' | 'portrait'): T[] {
  const paper = paperSize(layout);
  const all: readonly PageBox[] = [grid, ...boxes];
  const left = Math.min(...all.map(b => b.left));
  const top = Math.min(...all.map(b => b.top));
  const right = Math.max(...all.map(b => b.left + b.width));
  const bottom = Math.max(...all.map(b => b.top + b.height));
  const scale = Math.min(
    1,
    (paper.width - 2 * PDF_MARGIN_PT) / (right - left),
    (paper.height - 2 * PDF_MARGIN_PT) / (bottom - top),
  );
  const x = moveAxis(left, right, paper.width, scale);
  const y = moveAxis(top, bottom, paper.height, scale);
  return boxes.map(b => ({ ...b, left: x(b.left), top: y(b.top), width: b.width * scale, height: b.height * scale }));
}

/**
 * A title that is not longer than the paper between its margins. A long name of a
 * competition used to run over both edges; without this it would now make all the photos
 * smaller. `along` is the side the text runs along. Null stays null.
 */
export function fitTitle<T extends { width: number; height: number }>(
  title: T | null, along: 'width' | 'height', layout: 'landscape' | 'portrait',
): T | null {
  const room = paperSize(layout)[along] - 2 * PDF_MARGIN_PT;
  if (!title || title[along] <= room) return title;
  const scale = room / title[along];
  return { ...title, width: title.width * scale, height: title.height * scale };
}
