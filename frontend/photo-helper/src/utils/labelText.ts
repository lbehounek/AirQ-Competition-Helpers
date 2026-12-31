/**
 * The white letter with a dark outline, the one way a label is drawn on a photo:
 * grid thumbnail, photo dialog and PDF all come here through `drawLabel`.
 *
 * WHY the outline (2026-12-31): the letter was plain white. On a bright field, on
 * concrete or on snow it could not be read, and on the white "no photo" cell of the
 * PDF it was not visible at all, so the point printed with no name. Black alone would
 * only move the problem to dark forest; white inside dark reads on both.
 */

/** Fill of the letter; unchanged since the first version. */
const LABEL_FILL = '#ffffff';

/** Near-black, so that the outline does not look like a hole on a dark photo. */
const LABEL_OUTLINE = '#111111';

/**
 * Outline width as a part of the font size. The stroke is centred on the edge of the
 * glyph and the fill covers its inner half, so 0.12 leaves a visible rim of 6 % of the
 * font size: a bit over 2 px at 38 px type, still a clear line in a small thumbnail.
 */
const OUTLINE_PER_FONT_SIZE = 0.12;

/** Outline width in canvas pixels for a font size; never under 2, or it disappears. */
export function outlineWidth(fontSize: number): number {
  return Math.max(2, fontSize * OUTLINE_PER_FONT_SIZE);
}

/**
 * Draw `text` with its baseline start at `x`, `y`; the font must be set already.
 *
 * The outline goes first and the letter over it, so the letter keeps exactly the shape
 * and weight it had. Joins are round because a miter join shoots spikes out of the
 * sharp corners of A, M or 4. The context is restored, so that nothing drawn later
 * (the circle) inherits the line style.
 */
export function drawOutlinedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  fontSize: number,
): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.strokeStyle = LABEL_OUTLINE;
  ctx.lineWidth = outlineWidth(fontSize);
  ctx.strokeText(text, x, y);
  ctx.fillStyle = LABEL_FILL;
  ctx.fillText(text, x, y);
  ctx.restore();
}
