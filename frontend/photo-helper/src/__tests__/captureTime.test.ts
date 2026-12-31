/** Reading when a photo was taken (2026-12-31). */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { readCaptureTime, readCaptureTimes } from '../utils/captureTime';

/** A JPEG with an EXIF block; `little` = the byte order of most phones and cameras. */
function jpeg(time: string | null, { little = true, subSeconds = '', padding = 0 } = {}): ArrayBuffer {
  const tiff = new DataView(new ArrayBuffer(200));
  const u16 = (at: number, v: number) => tiff.setUint16(at, v, little);
  const u32 = (at: number, v: number) => tiff.setUint32(at, v, little);
  const text = (at: number, v: string) => [...`${v}\0`].forEach((c, i) => tiff.setUint8(at + i, c.charCodeAt(0)));
  tiff.setUint16(0, little ? 0x4949 : 0x4d4d);
  u16(2, 42); u32(4, 8);
  u16(8, 1); u16(10, 0x8769); u16(12, 4); u32(14, 1); u32(18, 40); // directory 0: where the EXIF one is
  u16(40, time === null ? 0 : 2);
  if (time !== null) {
    u16(42, 0x9003); u16(44, 2); u32(46, 20); u32(50, 100); text(100, time);
    u16(54, 0x9291); u16(56, 2); u32(58, subSeconds.length + 1); text(62, subSeconds);
  }
  // Another block first, as files saved by an editor have.
  const other = [0xff, 0xe0, (padding + 2) >> 8, (padding + 2) & 0xff, ...new Array<number>(padding).fill(0)];
  const length = 2 + 6 + tiff.byteLength;
  return new Uint8Array([
    0xff, 0xd8, ...other, 0xff, 0xe1, length >> 8, length & 0xff, 0x45, 0x78, 0x69, 0x66, 0, 0,
    ...new Uint8Array(tiff.buffer), 0xff, 0xda, 0, 2,
  ]).buffer;
}

afterEach(() => vi.restoreAllMocks());

describe('time of taking', () => {
  it.each([[true], [false]])('is read in both byte orders (little-endian: %s)', (little) => {
    expect(readCaptureTime(jpeg('2026:05:01 10:20:30', { little, padding: 5000 }))).toBe('2026:05:01 10:20:30.');
  });
  it('with parts of a second, which tell photos of one burst apart', () => {
    expect(readCaptureTime(jpeg('2026:05:01 10:20:30', { subSeconds: '42' }))).toBe('2026:05:01 10:20:30.42');
  });
  it.each([
    ['no tag', jpeg(null)],
    ['a clock that was never set', jpeg('0000:00:00 00:00:00')],
    ['blanks', jpeg('    :  :     :  :  ')],
    ['a cut file', jpeg('2026:05:01 10:20:30').slice(0, 60)],
    ['no JPEG', new TextEncoder().encode('\x89PNG and something more').buffer as ArrayBuffer],
    ['an empty file', new ArrayBuffer(0)],
  ])('%s = no time', (_what, bytes) => expect(readCaptureTime(bytes)).toBeNull());

  it('one unreadable photo does not stop the others', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.stubGlobal('fetch', async (url: string) => {
      if (url === 'blob:gone') throw new TypeError('Failed to fetch');
      return new Response(jpeg('2026:05:01 10:20:30'));
    });
    const times = await readCaptureTimes([{ id: 'gone', url: 'blob:gone' }, { id: 'none', url: '' }, { id: 'ok', url: 'blob:ok' }]);
    expect([...times]).toEqual([['ok', '2026:05:01 10:20:30.']]);
    vi.unstubAllGlobals();
  });
});
