/**
 * When a photo was taken, read from the EXIF data of its JPEG file.
 *
 * WHY our own reader: it is one tag, and the library the map uses for it is not a part of
 * this app. The editor does not store the time; it is read when photos are to be placed in
 * the order they were taken, so it works for photos added years ago as well.
 */

/** EXIF is at the start of the file, in a block of at most 64 KB, behind other small ones. */
const READ_BYTES = 256 * 1024;

const EXIF_IFD = 0x8769;
const DATE_TIME_ORIGINAL = 0x9003;
const SUB_SECONDS = 0x9291;

/** Offset of the TIFF data inside a JPEG, or null when there is no EXIF block. */
function findTiff(view: DataView): number | null {
  if (view.byteLength < 4 || view.getUint16(0) !== 0xffd8) return null;
  // Blocks follow each other as marker, length, data; the picture itself starts at FFDA.
  for (let at = 2; at + 4 <= view.byteLength;) {
    const marker = view.getUint16(at);
    if (marker === 0xffda || (marker & 0xff00) !== 0xff00) return null;
    const isExif = marker === 0xffe1 && at + 10 <= view.byteLength
      && view.getUint32(at + 4) === 0x45786966; // "Exif"
    if (isExif) return at + 10;
    at += 2 + view.getUint16(at + 2);
  }
  return null;
}

/**
 * The time as `YYYY:MM:DD HH:MM:SS.sub`, the clock of the camera, or null. Texts of this
 * form sort by time. It has no time zone, so it must not become a `Date`.
 */
export function readCaptureTime(bytes: ArrayBuffer): string | null {
  const view = new DataView(bytes);
  try {
    const tiff = findTiff(view);
    if (tiff === null) return null;
    const little = view.getUint16(tiff) === 0x4949; // "II"
    const u16 = (at: number) => view.getUint16(tiff + at, little);
    const u32 = (at: number) => view.getUint32(tiff + at, little);
    /** Offset of the entry with `tag` in the directory at `ifd`, or null. */
    const entry = (ifd: number, tag: number): number | null => {
      for (let i = 0; i < u16(ifd); i++) if (u16(ifd + 2 + i * 12) === tag) return ifd + 2 + i * 12;
      return null;
    };
    /** The text of an entry; up to four characters are stored in the entry itself. */
    const text = (at: number | null): string => {
      if (at === null) return '';
      const length = u32(at + 4);
      const from = length <= 4 ? at + 8 : u32(at + 8);
      const chars = Array.from({ length: Math.min(length, 32) }, (_, i) => String.fromCharCode(view.getUint8(tiff + from + i)));
      return chars.join('').split('\0')[0].trim();
    };
    const pointer = entry(u32(4), EXIF_IFD);
    if (pointer === null) return null;
    const exif = u32(pointer + 8);
    const time = text(entry(exif, DATE_TIME_ORIGINAL));
    // A camera whose clock was never set writes zeros or spaces.
    if (!/^[1-9]\d{3}:\d\d:\d\d \d\d:\d\d:\d\d$/.test(time)) return null;
    return `${time}.${text(entry(exif, SUB_SECONDS))}`;
  } catch {
    return null; // Offsets pointing out of the file: a damaged block, so no time.
  }
}

/**
 * Times of the photos by id; one whose file has none, or cannot be read, is left out. One
 * file after another: only their starts stay in memory. Never rejects.
 */
export async function readCaptureTimes(photos: ReadonlyArray<{ id: string; url: string }>): Promise<Map<string, string>> {
  const times = new Map<string, string>();
  for (const { id, url } of photos) {
    if (!url.startsWith('blob:')) continue;
    try {
      const blob = await (await fetch(url)).blob();
      const time = readCaptureTime(await blob.slice(0, READ_BYTES).arrayBuffer());
      if (time) times.set(id, time);
    } catch (err) {
      console.warn('[captureTime] a photo could not be read:', id, err);
    }
  }
  return times;
}
