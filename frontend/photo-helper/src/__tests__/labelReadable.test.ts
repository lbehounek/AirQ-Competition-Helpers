/**
 * Bugs of the UX walk 2026-12-31: a plain white letter could not be read on a bright
 * photo, and the "no photo" cell of the PDF, which is white, printed without its name
 * (TP4 vanished from the sheet and the crew could not tell which point has no photo).
 *
 * jsdom draws nothing, so the 2D context records what it was asked to draw, with the
 * style it had at that moment.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { drawLabel } from '../utils/canvasUtils';
import { outlineWidth } from '../utils/labelText';
import type { ApiPhoto, ApiPhotoSet } from '../types/api';
import { makeCanvasState } from './support/testHelpers';

vi.mock('@react-pdf/renderer', () => ({
  Document: 'Document', Page: 'Page', Image: 'Image',
  StyleSheet: { create: (styles: unknown) => styles },
  pdf: () => ({ toBlob: async () => new Blob(['pdf'], { type: 'application/pdf' }) }),
}));
vi.mock('../components/PhotoEditorApi', () => ({ BASE_WIDTH: 300, drawCircle: vi.fn(), renderPhotoOnCanvas: vi.fn(async () => {}) }));
vi.mock('../utils/webglContextManager', () => ({ acquireDedicatedWebGLContext: () => null }));

interface Drawn { op: 'stroke' | 'fill'; text: string; x: number; y: number; color: string; font: string; lineWidth: number; lineJoin: string }
let drawn: Drawn[] = [];

/** A 2D context that writes down every text it draws; `save`/`restore` work as in a browser. */
function recordingContext() {
  const start = { fillStyle: '#000000', strokeStyle: '#000000', font: '10px sans-serif', lineWidth: 1, lineJoin: 'miter' };
  const saved: Array<typeof start> = [];
  const ctx = {
    ...start,
    save: () => { const { fillStyle, strokeStyle, font, lineWidth, lineJoin } = ctx; saved.push({ fillStyle, strokeStyle, font, lineWidth, lineJoin }); },
    restore: () => { Object.assign(ctx, saved.pop()); },
    measureText: () => ({ width: 40 }),
    strokeText: (text: string, x: number, y: number) => drawn.push({ op: 'stroke', text, x, y, color: ctx.strokeStyle, font: ctx.font, lineWidth: ctx.lineWidth, lineJoin: ctx.lineJoin }),
    fillText: (text: string, x: number, y: number) => drawn.push({ op: 'fill', text, x, y, color: ctx.fillStyle, font: ctx.font, lineWidth: ctx.lineWidth, lineJoin: ctx.lineJoin }),
    fillRect: vi.fn(), strokeRect: vi.fn(), clearRect: vi.fn(), drawImage: vi.fn(),
    scale: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
  };
  return ctx;
}

/** Brightness 0–255 of a `#rgb`/`#rrggbb` colour or of the names used here. */
const brightness = (color: string): number => {
  const hex = ({ white: '#ffffff', black: '#000000' } as Record<string, string>)[color] ?? color;
  const [r, g, b] = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16));
  return (r + g + b) / 3;
};

let context: ReturnType<typeof recordingContext>;
beforeEach(() => {
  drawn = [];
  context = recordingContext();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation((() => context) as never);
  HTMLCanvasElement.prototype.toBlob = vi.fn((cb: BlobCallback) => cb(new Blob(['jpeg'], { type: 'image/jpeg' })));
  HTMLCanvasElement.prototype.toDataURL = vi.fn(() => 'data:image/png;base64,x');
  URL.createObjectURL = vi.fn(() => 'blob:pdf');
  URL.revokeObjectURL = vi.fn();
  HTMLAnchorElement.prototype.click = vi.fn();
});
afterEach(() => { vi.restoreAllMocks(); });

const canvas = (width: number) => Object.assign(document.createElement('canvas'), { width, height: width * 0.75 });

/** The label is there, light, and has a dark line around it, drawn first. */
function expectReadable(label: string) {
  const [outline, letter, ...more] = drawn.filter(d => d.text === label);
  expect(more).toEqual([]);
  expect(outline).toMatchObject({ op: 'stroke', lineJoin: 'round' });
  expect(brightness(outline.color)).toBeLessThan(60);
  expect(letter.op).toBe('fill');
  expect(brightness(letter.color)).toBeGreaterThan(200);
  expect([outline.x, outline.y, outline.font]).toEqual([letter.x, letter.y, letter.font]);
  expect(outline.lineWidth).toBeGreaterThanOrEqual(2);
}

describe('a label on a photo can be read on any background (2026-12-31)', () => {
  // 300 = thumbnail, 600 = dialog of the time, 1600 = PDF.
  it.each([300, 600, 1600])('has a dark outline at %i px', (width) => {
    drawLabel(canvas(width), 'A', 'bottom-left', 'track');
    expectReadable('A');
  });

  it('the outline grows with the letter, so the screen looks like the paper', () => {
    const relative = [300, 600, 1600].map(width => {
      drawn = [];
      drawLabel(canvas(width), 'A', 'bottom-left', 'track');
      return drawn[0].lineWidth / width;
    });
    expect(relative[1]).toBeCloseTo(relative[0], 3);
    expect(relative[2]).toBeCloseTo(relative[0], 3);
    expect(outlineWidth(5)).toBe(2);
  });

  it('size and place of the letter stay as they were, and so does the style after it', () => {
    drawLabel(canvas(300), 'A', 'top-right', 'track');
    expect(drawn.at(-1)).toMatchObject({ op: 'fill', font: '38px Arial', x: 300 - 40 - 16, y: 38 + 16 });
    expect(context).toMatchObject({ lineWidth: 1, lineJoin: 'miter' });
  });
});

describe('a "no photo" cell in the PDF (2026-12-31)', () => {
  const photo = (id: string, extra: Partial<ApiPhoto> = {}): ApiPhoto =>
    ({ id, sessionId: 's', url: `blob:${id}`, filename: '', label: id, canvasState: makeCanvasState(), ...extra });

  it('prints the name of its point, not white on white', async () => {
    const { generatePDF } = await import('../utils/pdfGeneratorImpl');
    const set1: ApiPhotoSet = { title: '', photos: [photo('TP4', { isPlaceholder: true, url: '' })] };
    await generatePDF(set1, { title: '', photos: [] }, 's', 4 / 3, 'Pohár', 'landscape', undefined, undefined, 'turningpoint');
    expectReadable('TP4');
  });
});
