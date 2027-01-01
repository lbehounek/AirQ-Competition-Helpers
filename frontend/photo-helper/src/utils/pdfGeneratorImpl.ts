// Heavy PDF implementation (@react-pdf/renderer + pdfkit/fontkit/yoga/… ≈1.6 MB
// minified). NEVER import this module statically from app code — it is reached
// only through `./pdfGenerator`'s `import()`, which is what keeps it in its own
// Rollup async chunk (`pdfGeneratorImpl-*.js`) instead of the eager entry
// bundle. The build guard in `frontend/vite.chunks.ts` (`assertLazyOnly`) fails
// `vite build` if @react-pdf ever becomes statically reachable from the entry.

import React from 'react';
import { Document, Page, Image, pdf, StyleSheet } from '@react-pdf/renderer';
import type { ApiPhoto, ApiPhotoSet } from '../types/api';
import { downloadBlob } from '@airq/shared-platform';
import { dirnameOf, slugifyForFilename } from '@airq/shared-storage';
import { A4_LANDSCAPE_WIDTH_PT, calculateLandscapeGrid } from './pdfLandscapeGrid';
import { fitTitle, moveIntoMargins, type PageBox } from './pdfMargin';
import { getImageCache } from './imageCache';
import { BASE_WIDTH, drawCircle, renderPhotoOnCanvas } from '../components/PhotoEditorApi';
import { drawLabel } from './canvasUtils';
import { acquireDedicatedWebGLContext } from './webglContextManager';
import { fileTimestamp } from './fileTimestamp';
import { yieldToEventLoop } from './yieldToEventLoop';

// Hi-res target width for photos embedded in the PDF.
// At 1600 px wide, a 280 pt landscape A4 cell prints at >400 DPI —
// well above print quality. The on-screen canvas (300 px) was the
// pixelation cause: it was being upscaled ~4× by the PDF/printer.
const PDF_PHOTO_TARGET_WIDTH = 1600;
// JPEG quality for embedded photos. 0.95 is the practical sweet spot —
// near-lossless visually, file size manageable for 9–10 photos per page.
const PDF_PHOTO_JPEG_QUALITY = 0.95;

// Polyfill Buffer for @react-pdf/renderer
import { Buffer } from 'buffer';
if (typeof globalThis.Buffer === 'undefined') {
  globalThis.Buffer = Buffer;
}


// Branding (the small "created using …" line on every PDF page) is gated
// behind this flag. The promotional site is not yet live and the app isn't
// fully tested, so the user asked us to suppress it for the upcoming
// builds (feedback 2026-04-25). Flip back to `true` once the site goes live.
const BRANDING_ENABLED = false;

/**
 * Progress report emitted while an export runs.
 * `done`/`total` count photo CELLS across both pages (placeholders included);
 * they are only meaningful during the `render` phase, and `done === total`
 * from `compose` onwards.
 */
export interface PdfProgress {
  phase: 'render' | 'compose' | 'save';
  done: number;
  total: number;
}

/** The sheets of one kind in a PDF. */
export interface PdfPart {
  mode: 'track' | 'turningpoint';
  set1: ApiPhotoSet;
  set2: ApiPhotoSet;
  /**
   * Whether the editor shows these sheets now. Only then may the picture on screen stand
   * in for one that cannot be rendered: a photo can lie on the sheets of both kinds, with
   * another label on each.
   */
  onScreen: boolean;
}

/** What the parts of one PDF have in common. */
export interface PdfDocumentOptions {
  aspectRatio: number;
  competitionName?: string;
  layoutMode: 'landscape' | 'portrait';
  t?: (key: string) => string;
  competitionId?: string;
  onProgress?: (progress: PdfProgress) => void;
}

/** Optional extras for {@link generatePDF}; everything here is opt-in. */
export interface GeneratePdfOptions {
  onProgress?: (progress: PdfProgress) => void;
}

/**
 * Encode a canvas as JPEG for embedding in the PDF.
 * Resolves to a `Blob` on the happy path and to a data-URL string on any
 * fallback; never rejects, so a cell can always be produced.
 *
 * WHY not plain `toDataURL`: that is a SYNCHRONOUS main-thread encode (≈30–100
 * ms for 1600x1200 on a low-end laptop) that then inflates to a ~700 KB base64
 * string which @react-pdf immediately decodes again with `Buffer.from(…,
 * 'base64')`. `toBlob` is asynchronous and @react-pdf accepts `image/jpeg`
 * Blobs directly. A null blob (tainted or zero-sized canvas) or a `toBlob`
 * that throws falls back to the old data URL, so this is never worse than
 * before.
 */
const canvasToJpegSrc = (canvas: HTMLCanvasElement): Promise<Blob | string> =>
  new Promise((resolve) => {
    try {
      canvas.toBlob(
        (blob) => resolve(blob ?? canvas.toDataURL('image/jpeg', PDF_PHOTO_JPEG_QUALITY)),
        'image/jpeg',
        PDF_PHOTO_JPEG_QUALITY,
      );
    } catch {
      resolve(canvas.toDataURL('image/jpeg', PDF_PHOTO_JPEG_QUALITY));
    }
  });

// Brilliant workaround: Render text as image to bypass @react-pdf/renderer Unicode issues

interface TextImageResult {
  dataUrl: string;
  width: number;
  height: number;
}

// Header rasterisation is deliberately NOT cached and deliberately still uses
// the synchronous `toDataURL`. Measured cost: `createTextImage` runs at most
// twice per page (title + promo, and promo is off while BRANDING_ENABLED is
// false), each ≈90×1200–2400 px at 3× ≈ 0.1–0.2 MP, i.e. ≈1–5 ms of fillText +
// PNG encode — under 20 ms for a whole export, well below 0.5 % of a 10-photo
// run. A cache would also almost never hit: set1 and set2 headers differ in
// text. Photo labels do not come through here at all — `drawLabel` writes them
// straight onto the photo canvas.
// Add when: a profile shows header rasterisation mattering — memoize by
// `${text}|${rotated}|${fontSize}` in a Map local to one export run.
const createTextImage = (text: string, isRotated: boolean = true, fontSize: number = 18): TextImageResult | null => {
  if (!text.trim()) return null;
  
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    
    // High-resolution rendering constants
    const PIXEL_RATIO = 3; // 3x resolution for crisp PDF text
    const FONT_SIZE = fontSize; // Configurable font size
    const FONT_FAMILY = 'Arial, sans-serif'; // Excellent Unicode support
    const HORIZONTAL_PADDING = 40;
    // Vertical padding around the rasterised text, in logical pt. Originally
    // 12 pt; reduced to 4 pt (feedback 2026-05-10 — header band ate too much
    // vertical real estate, leaving photos visibly smaller than the page
    // could accommodate). For non-rotated headers VP becomes the entire
    // empty space above + below the text inside the image; for rotated
    // (portrait) headers VP becomes the gutter width, so a smaller value
    // also gives portrait pages more room for photos.
    const VERTICAL_PADDING = 4;
    const MIN_ROTATED_HEIGHT = 400; // Minimum height for rotated text
    
    // Configure font for text measurement
    ctx.font = `bold ${FONT_SIZE}px ${FONT_FAMILY}`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#000000';
    
    // Measure text dimensions
    const metrics = ctx.measureText(text);
    const textWidth = Math.ceil(metrics.width);
    const textHeight = Math.ceil(FONT_SIZE * 1.4);
    
    // Calculate logical canvas dimensions
    const logicalWidth = isRotated 
      ? textHeight + VERTICAL_PADDING
      : textWidth + HORIZONTAL_PADDING;
    
    const logicalHeight = isRotated
      ? Math.max(textWidth + HORIZONTAL_PADDING, MIN_ROTATED_HEIGHT)
      : textHeight + VERTICAL_PADDING;
    
    // Set high-resolution canvas size
    canvas.width = logicalWidth * PIXEL_RATIO;
    canvas.height = logicalHeight * PIXEL_RATIO;
    ctx.scale(PIXEL_RATIO, PIXEL_RATIO);
    
    // Configure high-quality text rendering
    ctx.font = `bold ${FONT_SIZE}px ${FONT_FAMILY}`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'center';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    
    // Draw text with rotation if needed
    if (isRotated) {
      ctx.translate(logicalWidth / 2, logicalHeight / 2);
      ctx.rotate(-Math.PI / 2);
      ctx.fillText(text, 0, 0);
    } else {
      ctx.fillText(text, logicalWidth / 2, logicalHeight / 2);
    }
    
    return {
      dataUrl: canvas.toDataURL('image/png', 1.0),
      width: logicalWidth,
      height: logicalHeight
    };
  } catch (error) {
    console.error('Failed to create text image:', error);
    return null;
  }
};

const createMultilineTextImage = (lines: string[], fontSize: number = 12): TextImageResult | null => {
  if (!lines.length || lines.every(line => !line.trim())) return null;
  
  try {
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    
    // High-resolution rendering constants
    const PIXEL_RATIO = 3; // 3x resolution for crisp PDF text
    const FONT_SIZE = fontSize;
    const FONT_FAMILY = 'Arial, sans-serif'; // Excellent Unicode support
    const HORIZONTAL_PADDING = 20;
    const VERTICAL_PADDING = 8;
    const LINE_SPACING = fontSize * 0.1; // 10% of font size for tighter line spacing
    
    // Configure font for text measurement
    ctx.font = `bold ${FONT_SIZE}px ${FONT_FAMILY}`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#000000';
    
    // Measure text dimensions. Only the widest line matters — the per-line
    // widths were collected into an array that nothing ever read (drawing is
    // right-aligned, so each line positions itself off `rightX`).
    let maxWidth = 0;
    for (const line of lines) {
      maxWidth = Math.max(maxWidth, Math.ceil(ctx.measureText(line).width));
    }

    const lineHeight = Math.ceil(FONT_SIZE * 1.2);
    const totalHeight = (lineHeight * lines.length) + (LINE_SPACING * (lines.length - 1));
    
    // Calculate logical canvas dimensions
    const logicalWidth = maxWidth + HORIZONTAL_PADDING;
    const logicalHeight = totalHeight + VERTICAL_PADDING;
    
    // Set high-resolution canvas size
    canvas.width = logicalWidth * PIXEL_RATIO;
    canvas.height = logicalHeight * PIXEL_RATIO;
    ctx.scale(PIXEL_RATIO, PIXEL_RATIO);
    
    // Configure high-quality text rendering
    ctx.font = `bold ${FONT_SIZE}px ${FONT_FAMILY}`;
    ctx.textBaseline = 'top';
    ctx.fillStyle = '#000000';
    ctx.textAlign = 'right';
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    
    // Draw each line aligned to the right
    const startY = VERTICAL_PADDING / 2;
    const rightX = logicalWidth - (HORIZONTAL_PADDING / 2);
    lines.forEach((line, index) => {
      const y = startY + (index * (lineHeight + LINE_SPACING));
      ctx.fillText(line, rightX, y);
    });
    
    return {
      dataUrl: canvas.toDataURL('image/png', 1.0),
      width: logicalWidth,
      height: logicalHeight
    };
  } catch (error) {
    console.error('Failed to create multiline text image:', error);
    return null;
  }
};

/**
 * What the file is called first, by what is inside: locale key and English fallback.
 * One photo kind has its own name since 2026-04-23, so that a folder of exports is legible.
 */
const fileNameOf = (parts: readonly PdfPart[]): [key: string, fallback: string] =>
  parts.length > 1 ? ['pdf.file.all', 'enroute-and-tp-photos']
    : parts[0].mode === 'turningpoint' ? ['pdf.file.turningPoint', 'tp-photos']
      : ['pdf.file.track', 'enroute-photos'];

/**
 * The actual export. Not exported — callers go through `generatePDF` or
 * `generateJointPDF`, which add the in-flight guard. The parts follow each other in the
 * given order. Nothing is stored before every page of every part is rendered, so a
 * failure in the last part leaves no half PDF. Resolves when the PDF has been saved/downloaded;
 * rejects (with `renderFailures` attached) when any photo cell could not be
 * rendered at all.
 */
const runGeneratePdf = async (
  parts: readonly PdfPart[],
  { aspectRatio, competitionName, layoutMode, t, competitionId, onProgress }: PdfDocumentOptions,
): Promise<string | null> => {
  // Per-page discriminator drawn in front of `setTitle | competitionName`
  // so a printed sheet identifies which kind of photos it carries
  // (feedback 2026-04-23). Translatable; falls back to English.
  const headerLabelFor = (mode: PdfPart['mode'], pageKey: 'set1' | 'set2'): string => {
    if (mode === 'turningpoint') {
      return t ? t('pdf.header.turningPoint') : 'TP photos'
    }
    if (pageKey === 'set1') {
      return t ? t('pdf.header.trackSet1') : 'enroute photos first set'
    }
    return t ? t('pdf.header.trackSet2') : 'enroute photos second set'
  }
  
  // Private WebGL context for this export. See `acquireDedicatedWebGLContext`
  // for why the editor's shared pool must not be borrowed here. `null` when
  // WebGL is unavailable — `renderPhotoOnCanvas` then takes its CPU path,
  // exactly as every export did before WP2d.
  const dedicatedGl = acquireDedicatedWebGLContext();

  // Per-photo render result. `src` is whatever @react-pdf should embed: a
  // JPEG Blob normally, a data URL when the Blob encode was unavailable.
  // `degraded` flags the case where the hi-res
  // render threw but the on-screen DOM fallback succeeded — the PDF will
  // still include the cell, but at the lower resolution of the live grid
  // canvas, which is a visible quality regression vs the hi-res path.
  // `failed` flags the case where BOTH paths failed and the cell would
  // otherwise be silently omitted from the printed answer-sheet.
  type PhotoRenderResult =
    | { kind: 'ok'; src: Blob | string }
    | { kind: 'degraded'; src: Blob | string; photoId: string }
    | { kind: 'failed'; photoId: string; error: unknown };

  // Render the photo to a hi-res offscreen canvas and return a JPEG data URL.
  // The on-screen grid canvas is only 300 px wide, which the PDF/printer was
  // upscaling ~4× for an A4 cell at 300 DPI — that was the pixelation cause.
  // Re-rendering at PDF_PHOTO_TARGET_WIDTH bakes in zoom/pan/effects/label/circle
  // at print resolution, then the PDF embeds a sharp JPEG.
  //
  // Returns a tagged result rather than `null` on failure so the page-level
  // caller can collect failures and surface them to the user. The previous
  // shape (`Promise<string | null>`) let a render failure silently omit a
  // photo cell from the printed sheet — for a competition answer-sheet
  // workflow that's a correctness bug, not cosmetic (feedback 2026-05-12).
  const getPhotoDataUrl = async (photo: ApiPhoto, { mode, onScreen }: PdfPart): Promise<PhotoRenderResult> => {
    // "No photo" placeholder: draw a blank white cell with a thin border, a
    // centered "no photo" caption, and the slot's TP/SP/FP label — no image.
    // Returns kind:'ok' so it lands at its grid position and never counts as a
    // render failure (a genuinely missing image still flows to the catch below
    // and aborts the export — placeholders never mask real failures).
    if (photo.isPlaceholder) {
      const canvas = document.createElement('canvas');
      canvas.width = PDF_PHOTO_TARGET_WIDTH;
      canvas.height = Math.round(PDF_PHOTO_TARGET_WIDTH / aspectRatio);
      const ctx = canvas.getContext('2d');
      if (ctx) {
        const scale = canvas.width / BASE_WIDTH;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.strokeStyle = '#cccccc';
        ctx.lineWidth = Math.max(1, Math.round(scale));
        ctx.strokeRect(0, 0, canvas.width, canvas.height);
        ctx.fillStyle = '#9e9e9e';
        ctx.font = `${Math.round(28 * scale)}px Arial`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(t ? t('photo.noPhotoCell') : 'No photo', canvas.width / 2, canvas.height / 2);
        ctx.textAlign = 'start';
        ctx.textBaseline = 'alphabetic';
      }
      drawLabel(canvas, photo.label, photo.canvasState.labelPosition ?? 'bottom-left', mode);
      return { kind: 'ok', src: await canvasToJpegSrc(canvas) };
    }
    try {
      // Loaded images are normally already cached by the editor grid; this
      // reuses them and falls back to a load if missing (e.g., off-screen).
      const cache = getImageCache();
      const image = await cache.getImageByUrl(photo.url);

      const canvas = document.createElement('canvas');
      canvas.width = PDF_PHOTO_TARGET_WIDTH;
      canvas.height = Math.round(PDF_PHOTO_TARGET_WIDTH / aspectRatio);

      // Render with the SAME shader the live preview uses, via this export's
      // private context (8th arg). That is what makes the printed sheet match
      // what the user tuned in the editor: the CPU path this used to force is
      // a separate implementation with a different white-balance gain, an
      // inverted tint direction and a different sharpen kernel, so the sheet
      // never looked like the preview.
      // `dedicatedGl` is null when WebGL is unavailable, and
      // `applyWebGLEffects` returns null on a lost context, an oversize source
      // or a downsized drawing buffer — all of which fall through to
      // `renderPhotoOnCanvas`'s CPU path exactly as before.
      // The 9th arg (webglManager) stays undefined so the export can never
      // borrow — and resize — one of the editor grid's pooled contexts.
      await renderPhotoOnCanvas(
        canvas,
        image,
        photo.canvasState,
        photo.label,
        undefined,
        undefined,
        false,
        dedicatedGl?.context ?? null,
        undefined,
        aspectRatio,
        BASE_WIDTH / aspectRatio,
        false,
        true,
        mode,
        undefined, // no shared scratch buffer: one render per photo, then gone
        // Bypass the resize cache. 1600 px × this photo's zoom is a size the
        // editor never asks for, so an entry buys nothing and evicts the
        // large-modal entries the cache exists for — at the price of a
        // full-size canvas clone per photo. Per-call, NOT a process-wide
        // suspend: the export yields between photos, so the user can open the
        // modal and drag a slider while it runs, and those redraws must still
        // be cached.
        true,
      );

      // Circle overlay (drawn after the photo, same as the live editor).
      const circle = photo.canvasState.circle;
      if (circle && circle.visible) {
        drawCircle(canvas, circle, canvas.width / BASE_WIDTH);
      }

      return { kind: 'ok', src: await canvasToJpegSrc(canvas) };
    } catch (error) {
      console.warn(`Failed to render hi-res photo for PDF (${photo.id}):`, error);
      // Last-resort fallback: scrape whatever the on-screen canvas has so
      // the PDF still produces output rather than failing the whole export.
      // Flagged as `degraded` so the caller can warn the user that some
      // photos printed at the lower live-grid resolution.
      try {
        const canvasElement = onScreen
          ? document.querySelector<HTMLCanvasElement>(`canvas[data-photo-id="${photo.id}"]`)
          : null;
        if (canvasElement) {
          return {
            kind: 'degraded',
            src: await canvasToJpegSrc(canvasElement),
            photoId: photo.id,
          };
        }
      } catch {
        // Deliberately silent, and not a swallowed failure: the *original*
        // error was already logged above, and falling out of this block
        // returns `kind: 'failed'`, which `generatePDF` collects and turns
        // into a thrown, user-visible abort. Logging the scrape failure too
        // would just add noise for a fallback that was never guaranteed.
      }
      return { kind: 'failed', photoId: photo.id, error };
    }
  };

  // Collected across the whole `generatePDF` run so the caller (UI button
  // handler) can surface a single combined alert at the end instead of one
  // per page. `failed` is the show-stopper case: cell would be blank.
  // `degraded` is the soft-warning case: cell is present but lower quality.
  const renderFailures: { photoId: string; error: unknown }[] = [];
  const renderDegraded: string[] = [];

  // Landscape pages render the rotated header on the left for 4:3 photos —
  // the FAI official answer-sheet ratio. A 3×3 grid of 4:3 photos is
  // height-constrained on A4 landscape (grid aspect 1.333 < page aspect
  // 1.415), so the grid already fills the page vertically with horizontal
  // slack on the sides. Moving the header into that side slack reclaims
  // the ~22pt top band, growing cells from ≈254×191pt to ≈261×196pt
  // (feedback 2026-05-12). Other aspect ratios keep the top band because
  // they don't have horizontal slack to host the rotated header.
  const useSideHeader = layoutMode === 'landscape' && Math.abs(aspectRatio - 4/3) < 1e-6;

  // Clean layout calculations
  // portraitGutterWidth: measured width of rotated header gutter (portrait mode)
  // landscapeHeaderHeight: measured header height (landscape mode)
  // headerTopPad: top padding for header text (default ~1mm)
  // pageCount: number of photos on this specific page — used to pick a
  // landscape grid (3×3 vs 5×2) for rally turning-point pages with 10
  // photos (feedback 2026-05-03). Defaults to a value that selects the
  // legacy 3×3 to keep all existing call-sites unchanged.
  const calculateLayout = (
    portraitGutterWidth: number = 15,
    landscapeHeaderExtent: number = 25,
    headerTopPad: number = 2.83,
    pageCount: number = 0,
    landscapeHeaderPlacement: 'top' | 'left' = 'top',
  ) => {
    if (layoutMode === 'portrait') {
      // A4 Portrait: 595 x 842 points
      const pageWidth = 595;
      const pageHeight = 842;
      const margin = 5; // keep small inner margin for rotated text stability
      const textWidth = portraitGutterWidth; // Width for rotated text along left edge (measured)
      const gap = 2.83; // 1mm in points
      
      // Available space for photos
      const availableWidth = pageWidth - (2 * margin) - textWidth;
      const availableHeight = pageHeight - (2 * margin);
      
      // Calculate photo size for 2x5 grid
      const photoWidth = Math.floor((availableWidth - gap) / 2);
      const photoHeight = Math.floor((availableHeight - (4 * gap)) / 5);
      
      // Ensure aspect ratio
      const correctedHeight = Math.min(photoHeight, photoWidth / aspectRatio);
      const correctedWidth = correctedHeight * aspectRatio;
      
      // Center the grid
      const totalWidth = (correctedWidth * 2) + gap;
      const totalHeight = (correctedHeight * 5) + (gap * 4);
      
      const startX = textWidth + margin + (availableWidth - totalWidth) / 2;
      const startY = margin + (availableHeight - totalHeight) / 2;
      
      return {
        photoWidth: correctedWidth,
        photoHeight: correctedHeight,
        startX,
        startY,
        gap,
        cols: 2,
        rows: 5,
        textX: 5, // Text position at left edge
        textY: pageHeight / 2 // Center vertically
      };
    } else {
      // Landscape grid math (3×3 vs 5×2 selection) lives in
      // `pdfLandscapeGrid.ts` so the boundary at pageCount >= 10 and the
      // centering arithmetic are unit-testable. Returns the same shape
      // the previous inline block produced.
      return calculateLandscapeGrid(aspectRatio, landscapeHeaderExtent, headerTopPad, pageCount, landscapeHeaderPlacement);
    }
  };

  /**
   * The photos a page will actually render, i.e. `photos` truncated to the
   * grid's cell count. Returns a slice (possibly containing holes on
   * defensive data), never a copy of the whole set.
   *
   * Safe to call with the DEFAULT header extents even though `createPage`
   * re-measures them: `rows`/`cols` depend only on `layoutMode` (portrait is a
   * fixed 2×5) and `pageCount` (landscape switches to 5×2 at 10 photos, see
   * `pdfLandscapeGrid.ts`). A measured header only moves gutters and cell
   * sizes, never the grid shape — so this is exactly the set `createPage`
   * renders, which is what makes the progress total correct before either page
   * is built.
   */
  const photosToRenderFor = (photoSet: ApiPhotoSet): ApiPhoto[] => {
    const { rows, cols } = calculateLayout(15, 25, 2.83, photoSet.photos.length);
    return photoSet.photos.slice(0, rows * cols);
  };


  // Simplified styles - no more text styling needed!
  const styles = StyleSheet.create({
    page: {
      backgroundColor: '#ffffff',
    }
  });

  // Create a single page (compute a local layout per page)
  const createPage = async (part: PdfPart, setKey: 'set1' | 'set2') => {
    const photoSet = part[setKey];
    const setTitle = photoSet.title;
    const pageKey = `${part.mode}-${setKey}`;
    // Everything on the page as pictures with a place on the whole paper. They get their
    // margin together at the end, see `moveIntoMargins`.
    const images: (PageBox & { key: string; src: Blob | string })[] = [];
    // Per-page count drives the landscape rally turning-point grid
    // selection (3×3 vs 5×2). Other modes ignore it.
    const pageCount = photoSet.photos.length;
    let localLayout = calculateLayout(15, 25, 2.83, pageCount);
    
    // Add header/title
    const modeLabel = headerLabelFor(part.mode, setKey);
    if (layoutMode === 'portrait') {
      // Create rotated text as image - perfect Czech character support!
      // Prepend mode label, then setTitle | competitionName, then promo.
      const titleAndCompetition = setTitle && competitionName
        ? `${setTitle} | ${competitionName}`
        : setTitle || competitionName || '';
      const mergedTitleText = titleAndCompetition
        ? `${modeLabel} • ${titleAndCompetition}`
        : modeLabel;
      const promotionalText = BRANDING_ENABLED
        ? (t
          ? `${t('pdf.promotional.line1')} ${t('pdf.promotional.line2')}`
          : 'created using zavody.behounek.it')
        : '';
      const headerText = mergedTitleText
        ? (promotionalText ? `${mergedTitleText} • ${promotionalText}` : mergedTitleText)
        : promotionalText;
      const headerImage = fitTitle(createTextImage(headerText, true), 'height', layoutMode);
      if (headerImage) {
        // Recalculate layout with actual measured gutter width
        const measuredGutter = Math.max(15, Math.ceil(headerImage.width));
        localLayout = calculateLayout(measuredGutter, 25, 2.83, pageCount);
        // Calculate positioning to center along left edge
        const pageHeight = 842; // A4 portrait height
        const topPosition = (pageHeight - headerImage.height) / 2; // Center vertically
        
        images.push({
          key: `header-${pageKey}`,
          src: headerImage.dataUrl,
          left: 2, // Close to left edge
          top: topPosition,
          width: headerImage.width, // Use actual canvas width
          height: headerImage.height, // Use actual canvas height
        });
      }
    } else if (useSideHeader) {
      // Landscape + 4:3 → rotated header in a left gutter (same idea as
      // portrait). Concatenates the same mode label + setTitle |
      // competition string so the printed sheet reads identically; the
      // promo line is omitted in side-mode because there is no horizontal
      // band left to host it without overlapping the photo grid.
      const titleAndCompetition = setTitle && competitionName
        ? `${setTitle} | ${competitionName}`
        : setTitle || competitionName || '';
      const mergedTitleText = titleAndCompetition
        ? `${modeLabel} • ${titleAndCompetition}`
        : modeLabel;
      const promotionalText = BRANDING_ENABLED
        ? (t
          ? `${t('pdf.promotional.line1')} ${t('pdf.promotional.line2')}`
          : 'created using zavody.behounek.it')
        : '';
      const headerText = mergedTitleText
        ? (promotionalText ? `${mergedTitleText} • ${promotionalText}` : mergedTitleText)
        : promotionalText;
      // 14pt font for the rotated landscape header — the gutter is short
      // (~595pt of vertical room) so we can afford a slightly larger size
      // than portrait (which defaults to 18pt but has 842pt to play with).
      const headerImage = fitTitle(createTextImage(headerText, true, 14), 'height', layoutMode);
      if (headerImage) {
        const headerTopPad = 2.83; // ~1mm from the left edge
        const measuredGutter = Math.max(15, Math.ceil(headerImage.width));
        // Call the landscape grid directly rather than via `calculateLayout`:
        // that wrapper's return type is the portrait|landscape union, and only
        // the landscape arm carries `headerX`/`headerY`. We are provably in the
        // landscape branch here, so binding the concrete result keeps the
        // header coordinates visible without a cast.
        const landscapeLayout = calculateLandscapeGrid(aspectRatio, measuredGutter, headerTopPad, pageCount, 'left');
        localLayout = landscapeLayout;
        // Center the rasterised header image vertically within the page —
        // the image is taller than its text (MIN_ROTATED_HEIGHT=400) but
        // the text is drawn at the image's centre, so centering the
        // image centers the text.
        const pageHeight = 595; // A4 landscape height
        const topPosition = (pageHeight - headerImage.height) / 2;
        images.push({
          key: `header-${pageKey}`,
          src: headerImage.dataUrl,
          left: landscapeLayout.headerX,
          top: topPosition,
          width: headerImage.width,
          height: headerImage.height,
        });
      }
    } else {
      // Horizontal header as images (landscape, non-4:3) — prepend the mode
      // label so the reader can tell at a glance what kind of sheet they're
      // holding. 4:3 photos use the side-header branch above to reclaim the
      // ~22pt the top band would otherwise eat (feedback 2026-05-12).
      const titleAndCompetition = setTitle && competitionName
        ? `${setTitle} | ${competitionName}`
        : setTitle || competitionName || '';
      const mergedTitleText = titleAndCompetition
        ? `${modeLabel} • ${titleAndCompetition}`
        : modeLabel;
      // 11pt header font keeps the top band tight (~23pt) for non-4:3
      // ratios that still use it. Originally reduced from 18pt (feedback
      // 2026-05-10) when 3:2 used this branch — kept at 11pt because the
      // smaller band is the right default for 16:9 and any future ratio.
      const mergedTitleImage = fitTitle(createTextImage(mergedTitleText, false, 11), 'width', layoutMode);

      // Create two-line promotional text with half the font size
      const promotionalLines = BRANDING_ENABLED
        ? (t
          ? [t('pdf.promotional.line1'), t('pdf.promotional.line2')]
          : ['created using', 'zavody.behounek.it'])
        : null;
      const promotionalImage = promotionalLines ? createMultilineTextImage(promotionalLines, 9) : null;

      // Measure header height and recompute layout to avoid overlap
      const headerTopPad = 2.83; // ~1mm from the top edge
      const measuredHeaderHeight = Math.max(
        mergedTitleImage?.height || 0,
        promotionalImage?.height || 0
      );
      // Same reason as the 'left'-placement branch above: bind the concrete
      // landscape layout so `headerY` survives the union.
      const landscapeLayout = calculateLandscapeGrid(aspectRatio, measuredHeaderHeight, headerTopPad, pageCount, 'top');
      localLayout = landscapeLayout;

      if (mergedTitleImage) {
        // Place merged title at top-left
        images.push({
          key: `merged-title-${pageKey}`,
          src: mergedTitleImage.dataUrl,
          left: headerTopPad, // ~1mm from left edge
          top: landscapeLayout.headerY,
          width: mergedTitleImage.width,
          height: mergedTitleImage.height,
        });
      }

      if (promotionalImage) {
        // Place two-line promotional text on the right
        images.push({
          key: `promotional-${pageKey}`,
          src: promotionalImage.dataUrl,
          left: A4_LANDSCAPE_WIDTH_PT - headerTopPad - promotionalImage.width, // ~1mm from right edge
          top: landscapeLayout.headerY,
          width: promotionalImage.width,
          height: promotionalImage.height,
        });
      }
    }
    
    const photosToRender = photosToRenderFor(photoSet);

    // Decode every source image up front, overlapped. Only the DECODE is
    // parallel — the renders below are sequential (see why immediately after).
    // A per-photo load error is deliberately swallowed here; the render loop
    // asks the cache again inside `getPhotoDataUrl`, where a failure is
    // classified and surfaced as it always was.
    await Promise.all(
      photosToRender
        .filter((p) => p && !p.isPlaceholder)
        .map((p) => getImageCache().getImageByUrl(p.url).catch(() => null)),
    );

    // Render sequentially, yielding to the event loop after each photo.
    // WHY not `Promise.all`: each render is a long SYNCHRONOUS chunk (effects
    // + JPEG encode) and running them "in parallel" only interleaved their
    // await points — the window still froze for the whole export and no
    // progress could ever paint. One photo at a time plus a macrotask hop
    // gives the browser a rendering opportunity between cells at a cost of
    // ≈1–4 ms each.
    const renderResults: (PhotoRenderResult | null)[] = [];
    for (const p of photosToRender) {
      if (!p) {
        renderResults.push(null);
        continue;
      }
      // DEV-only User Timing marks, kept OUTSIDE the failure-classifying
      // try/catch inside `getPhotoDataUrl` so instrumentation can never turn a
      // good cell into a failed one. Guarded by typeof as well as DEV because
      // not every runtime this file is loaded in has User Timing.
      const canMark =
        import.meta.env?.DEV === true &&
        typeof performance !== 'undefined' &&
        typeof performance.mark === 'function' &&
        typeof performance.measure === 'function';
      if (canMark) {
        try {
          performance.mark(`pdf-photo-${p.id}-start`);
        } catch { /* instrumentation must never fail a cell */ }
      }

      renderResults.push(await getPhotoDataUrl(p, part));

      if (canMark) {
        try {
          performance.measure('pdf-photo-render', `pdf-photo-${p.id}-start`);
        } catch { /* instrumentation must never fail a cell */ }
      }

      done += 1;
      report('render');
      await yieldToEventLoop();
    }

    // Add photos. Use the tagged result so render failures don't silently
    // omit cells from the printed sheet — failures get tracked at the
    // generatePDF level and surfaced to the user as a single combined alert
    // after both pages have rendered.
    for (let row = 0; row < localLayout.rows; row++) {
      for (let col = 0; col < localLayout.cols; col++) {
        const index = row * localLayout.cols + col;
        const photo = photoSet.photos[index];

        if (photo) {
          const result = renderResults[index];
          if (!result) continue; // index past photos[].length; not a failure
          if (result.kind === 'failed') {
            renderFailures.push({ photoId: result.photoId, error: result.error });
            continue;
          }
          if (result.kind === 'degraded') {
            renderDegraded.push(result.photoId);
          }
          {
            const x = localLayout.startX + col * (localLayout.photoWidth + localLayout.gap);
            const y = localLayout.startY + row * (localLayout.photoHeight + localLayout.gap);
            
            images.push({
              key: `photo-${pageKey}-${index}`,
              src: result.src,
              left: x,
              top: y,
              width: localLayout.photoWidth,
              height: localLayout.photoHeight,
            });
          }
        }
      }
    }
    
    const { startX, startY, gap, cols, rows, photoWidth, photoHeight } = localLayout;
    const grid: PageBox = {
      left: startX, top: startY,
      width: cols * photoWidth + (cols - 1) * gap,
      height: rows * photoHeight + (rows - 1) * gap,
    };
    return React.createElement(Page, {
      key: pageKey,
      size: 'A4',
      orientation: layoutMode,
      style: styles.page
    }, moveIntoMargins(images, grid, layoutMode).map(({ key, src, ...box }) =>
      React.createElement(Image, { key, src, style: { position: 'absolute', ...box } })));
  };

  // Create document
  const pages: React.ReactElement[] = [];

  // The sheets to print, in the order of the parts. An empty one makes no page.
  const sheets = parts.flatMap(part => (['set1', 'set2'] as const).map(setKey => ({ part, setKey })))
    .filter(({ part, setKey }) => part[setKey].photos.length > 0);

  // Progress accounting. `total` is every cell all pages will render,
  // computed BEFORE any rendering starts so the UI can show "3 of 9" from the
  // first report. `filter(Boolean)` is a no-op on well-formed `ApiPhoto[]` but
  // mirrors the render loop's hole handling, so `done === total` still holds
  // if a set ever arrives with a sparse array.
  const total = sheets
    .reduce((n, { part, setKey }) => n + photosToRenderFor(part[setKey]).filter(Boolean).length, 0);
  let done = 0;
  /** Emit one progress tick; a caller without `onProgress` costs nothing. */
  const report = (phase: PdfProgress['phase']) => onProgress?.({ phase, done, total });

  try {
    // The cache bypass rides on each `renderPhotoOnCanvas` call instead of a
    // process-wide flag around this block — see the `true` argument at the
    // hi-res render, and why, there.
    for (const { part, setKey } of sheets) pages.push(await createPage(part, setKey));

    // Release the GPU context the moment the last photo is rendered. It can be
    // holding a ~69 MB drawing buffer, and everything below — PDF composition
    // and especially the native save dialog — can take minutes. The `finally`
    // below stays as the safety net; `dispose` is idempotent.
    dedicatedGl?.dispose();

    const pdfDocument = React.createElement(Document, {}, pages);

    // Surface per-photo render failures BEFORE we ship a partial PDF to the
    // user. Previously a thrown render would log a console.warn and produce a
    // PDF with silently blank cells — for an FAI answer-sheet, that's a
    // correctness bug (feedback 2026-05-12). Caller (UI button handler) is
    // expected to wrap `generatePDF` in try/catch and alert on this error.
    if (renderFailures.length > 0) {
      const ids = renderFailures.map(f => f.photoId).join(', ');
      const err = new Error(
        `PDF export aborted: ${renderFailures.length} photo(s) failed to render (${ids}). ` +
        `Re-open the affected photos and try again.`,
      );
      // Attach the underlying error array for callers that want to log or
      // present the original cause chain.
      (err as Error & { renderFailures?: unknown[] }).renderFailures = renderFailures;
      throw err;
    }
    // Degraded path: hi-res render failed but the on-screen fallback succeeded,
    // so the PDF still has every cell — just at the lower live-grid resolution
    // for the affected ids. Log so this shows up in DevTools without blocking
    // the export; UI can decide whether to surface a soft warning.
    if (renderDegraded.length > 0) {
      console.warn(
        `[generatePDF] ${renderDegraded.length} photo(s) used the DOM-canvas fallback (lower resolution): ${renderDegraded.join(', ')}`,
      );
    }

    // Generate and download
    try {
      // Composition is one long synchronous-ish chunk with no interior yield
      // points of ours, so tell the UI what it is waiting on and give the
      // progress commit a chance to paint before we enter it.
      report('compose');
      await yieldToEventLoop();

      const blob = await pdf(pdfDocument).toBlob();
      const timestamp = fileTimestamp(new Date());

      // Mode-aware download name so a folder of exports stays sortable —
      // feedback 2026-04-23: distinguish enroute (track) PDFs from
      // turning-point PDFs in the file name itself.
      // Feedback 2026-05-10: also embed the slugified competition name when
      // we have one, so a folder containing exports from several events stays
      // self-identifying. The timestamp stays in the suffix because users
      // re-export multiple times during prep and want to disambiguate runs.
      // In the language of the page since 2026-12-31: "enroute-photos" said nothing to a
      // Czech organiser.
      const [prefixKey, englishPrefix] = fileNameOf(parts);
      const filenamePrefix = t ? slugifyForFilename(t(prefixKey)) : englishPrefix;
      const competitionSlug = competitionName ? slugifyForFilename(competitionName) : '';
      const fileName = competitionSlug
        ? `${filenamePrefix}-${competitionSlug}-${timestamp}.pdf`
        : `${filenamePrefix}-${timestamp}.pdf`;

      // From here on the user may be looking at a native save dialog, which
      // can stay open indefinitely — the caption should say "saving", not
      // "composing".
      report('save');

      // Prefer the Electron save dialog when running inside the desktop
      // bundle so the file lands in the competition's working folder
      // (feedback 2026-04-25). Fall back to the browser download path —
      // used in the web build and as a safety net if the IPC throws.
      const api = (typeof window !== 'undefined') ? window.electronAPI : null;
      if (api && typeof api.savePdf === 'function') {
        try {
          let workingDir: string | null = null;
          if (competitionId && api.competitions?.getWorkingDir) {
            workingDir = await api.competitions.getWorkingDir(competitionId);
          }
          const base64 = await new Promise<string>((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => {
              const result = reader.result as string;
              // strip `data:application/pdf;base64,` prefix
              resolve(result.split(',')[1] || '');
            };
            reader.onerror = () => reject(reader.error);
            reader.readAsDataURL(blob);
          });
          const savedPath: string | null = await api.savePdf(base64, fileName, workingDir || undefined);
          // Promote the directory the user actually picked to the
          // competition's working folder. Lets the user *steer* the default
          // for the next save dialog by simply navigating in this one
          // (feedback 2026-04-25). Shared `dirnameOf` handles drive-letter
          // roots, POSIX root, UNC, and trailing-separator edge cases.
          if (savedPath && competitionId && api.competitions?.setWorkingDir) {
            const dir = dirnameOf(savedPath);
            if (dir) {
              api.competitions.setWorkingDir(competitionId, dir).catch((err: unknown) => {
                console.warn('[workingDir] persist failed:', err);
              });
            }
          }
          // The user may have changed the name in the window, or closed it (null).
          return savedPath ? savedPath.split(/[\\/]/).pop() || fileName : null;
        } catch (err) {
          console.error('electronAPI.savePdf failed, falling back to browser download:', err);
        }
      }

      downloadBlob(blob, fileName);
      return fileName;
    } catch (error) {
      console.error('PDF generation failed:', error);
      throw error;
    }
  } finally {
    // Safety net: the eager dispose above only runs when rendering got
    // that far. Any throw before it (a render failure abort, a compose or
    // save error) must still release the context — `dispose` is idempotent,
    // so the double call on the happy path is free.
    dedicatedGl?.dispose();
  }
};

/**
 * In-flight export, or null. Module-level on purpose: a single PDF export is a
 * whole-application operation (one save dialog, one working-directory write),
 * not something a component instance owns.
 */
let exportInFlight: Promise<string | null> | null = null;

/** Start an export, or join the one that is running. Both public functions go through here. */
const exportOnce = (parts: readonly PdfPart[], common: PdfDocumentOptions): Promise<string | null> => {
  exportInFlight ??= runGeneratePdf(parts, common).finally(() => {
    exportInFlight = null;
  });
  return exportInFlight;
};

/**
 * One PDF with the sheets of several kinds, in the order of `parts`. Settles like
 * {@link generatePDF}, and each page is the same as in the PDF of its kind alone.
 */
export const generateJointPDF = (parts: readonly PdfPart[], common: PdfDocumentOptions): Promise<string | null> =>
  exportOnce(parts, common);

/**
 * Clean PDF generation with @react-pdf/renderer.
 *
 * Resolves once the PDF has been saved (Electron) or downloaded (web), to the name of the
 * file; to null when the user closed the save window without saving.
 * Rejects with an `Error` carrying `renderFailures` when one or more photo
 * cells could not be rendered at all — the caller is expected to surface that.
 *
 * A second call made WHILE an export is running returns the SAME promise
 * instead of starting another one. WHY this is now required: the export yields
 * to the event loop between photos, so the Generate button is clickable
 * mid-run; without coalescing, a second click would mean two dedicated GL
 * contexts, two `pdf().toBlob()` passes, two native save dialogs and two
 * racing `setWorkingDir` writes. The coalesced caller shares the first call's
 * outcome; its `onProgress` is deliberately not wired up (the first caller
 * owns the progress UI).
 *
 * All nine original positional parameters are unchanged; `options` is a tenth,
 * optional one, so existing call sites keep compiling untouched.
 */
export const generatePDF = (
  set1: ApiPhotoSet,
  set2: ApiPhotoSet,
  // Unused: photos arrive fully resolved in `set1`/`set2`. Kept for the call sites.
  _sessionId: string,
  aspectRatio = 4/3,
  competitionName?: string,
  layoutMode: 'landscape' | 'portrait' = 'landscape',
  t?: (key: string) => string,
  mode: 'track' | 'turningpoint' = 'track',
  competitionId?: string,
  options: GeneratePdfOptions = {},
): Promise<string | null> => {
  return exportOnce([{ mode, set1, set2, onScreen: true }], { aspectRatio, competitionName, layoutMode, t, competitionId, ...options });
};
