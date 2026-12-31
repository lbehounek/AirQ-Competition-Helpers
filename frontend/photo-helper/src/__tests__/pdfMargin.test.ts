import { describe, expect, it } from 'vitest';
import { PDF_MARGIN_PT, fitTitle, moveIntoMargins, paperSize, type PageBox } from '../utils/pdfMargin';
import { calculateLandscapeGrid } from '../utils/pdfLandscapeGrid';

// 5 mm around every page, so that a common printer does not cut the photos (2026-12-31).

const FIVE_MM_PT = 5 * 72 / 25.4;

/** The cells of a landscape page as the generator places them, `count` of them used. */
function landscapeCells(aspectRatio: number, count: number, placement: 'top' | 'left') {
  const l = calculateLandscapeGrid(aspectRatio, 24, 2.83, count, placement);
  const cells: PageBox[] = Array.from({ length: count }, (_, i) => ({
    left: l.startX + (i % l.cols) * (l.photoWidth + l.gap),
    top: l.startY + Math.floor(i / l.cols) * (l.photoHeight + l.gap),
    width: l.photoWidth, height: l.photoHeight,
  }));
  const grid: PageBox = {
    left: l.startX, top: l.startY,
    width: l.cols * l.photoWidth + (l.cols - 1) * l.gap, height: l.rows * l.photoHeight + (l.rows - 1) * l.gap,
  };
  return { cells, grid };
}

describe('moveIntoMargins', () => {
  it.each([
    [4 / 3, 9, 'left'], [4 / 3, 10, 'left'], [3 / 2, 9, 'top'], [3 / 2, 10, 'top'], [16 / 9, 9, 'top'], [16 / 9, 10, 'top'],
  ] as const)('keeps %f, %i photos, title %s at least 5 mm from every edge and in proportion', (ratio, count, placement) => {
    const { cells, grid } = landscapeCells(ratio, count, placement);
    const moved = moveIntoMargins(cells, grid, 'landscape');
    const paper = paperSize('landscape');
    for (const box of moved) {
      expect(box.left).toBeGreaterThanOrEqual(FIVE_MM_PT);
      expect(box.top).toBeGreaterThanOrEqual(FIVE_MM_PT);
      expect(box.left + box.width).toBeLessThanOrEqual(paper.width - FIVE_MM_PT);
      expect(box.top + box.height).toBeLessThanOrEqual(paper.height - FIVE_MM_PT);
      expect(box.width / box.height).toBeCloseTo(ratio, 6);
    }
    // One scale for photos and gaps, and only as much smaller as the margin needs.
    const scale = moved[0].width / cells[0].width;
    expect(scale).toBeGreaterThan(0.95);
    expect(scale).toBeLessThanOrEqual(1);
    expect(moved[1].left - moved[0].left).toBeCloseTo(scale * (cells[1].left - cells[0].left), 6);
    expect(moved.at(-1)!.top - moved[0].top).toBeCloseTo(scale * (cells.at(-1)!.top - cells[0].top), 6);
  });

  it('gives a sheet with two photos the same cells as a full one', () => {
    const { cells, grid } = landscapeCells(4 / 3, 9, 'left');
    const [first, second] = moveIntoMargins(cells, grid, 'landscape');
    const [firstOfTwo, secondOfTwo] = moveIntoMargins(cells.slice(0, 2), grid, 'landscape');
    for (const key of ['left', 'top', 'width', 'height'] as const) {
      expect(firstOfTwo[key]).toBeCloseTo(first[key], 6);
      expect(secondOfTwo[key]).toBeCloseTo(second[key], 6);
    }
  });

  it('leaves content alone that is small enough, and carries the other fields along', () => {
    const box = { left: 100, top: 100, width: 50, height: 50, key: 'a' };
    const [moved] = moveIntoMargins([box], box, 'portrait');
    expect(moved).toMatchObject({ width: 50, height: 50, key: 'a' });
  });
});

describe('fitTitle', () => {
  it('shortens a title longer than the paper and keeps its shape', () => {
    const title = fitTitle({ width: 24, height: 900 }, 'height', 'landscape')!;
    expect(title.height).toBeCloseTo(paperSize('landscape').height - 2 * PDF_MARGIN_PT, 6);
    expect(title.width / title.height).toBeCloseTo(24 / 900, 6);
  });
  it('leaves an ordinary one, and none at all, as they are', () => {
    const title = { width: 24, height: 400 };
    expect(fitTitle(title, 'height', 'landscape')).toBe(title);
    expect(fitTitle(null, 'width', 'landscape')).toBeNull();
  });
});
