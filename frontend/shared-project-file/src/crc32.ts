import type { ByteSource } from './bytes';
import { stopIfCancelled } from './cancel';

/**
 * CRC-32 as ZIP uses it, eight bytes per step ("slicing by 8").
 *
 * WHY not the usual byte by byte: a competition has gigabytes of photos and this is
 * the only work done on each byte, so it decides how long a save takes.
 */
const TABLES = buildTables();

/** The eight lookup tables, one after another in a single array. */
function buildTables(): Uint32Array {
  const tables = new Uint32Array(8 * 256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let bit = 0; bit < 8; bit++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    tables[n] = c >>> 0;
  }
  for (let n = 256; n < tables.length; n++) {
    const previous = tables[n - 256];
    tables[n] = (tables[previous & 0xff] ^ (previous >>> 8)) >>> 0;
  }
  return tables;
}

/** Continue a checksum with more bytes. Start with 0; the result is unsigned. */
export function crc32(bytes: Uint8Array, previous = 0): number {
  const t = TABLES;
  let c = ~previous;
  let i = 0;
  for (const end = bytes.length - 7; i < end; i += 8) {
    const low = c ^ (bytes[i] | (bytes[i + 1] << 8) | (bytes[i + 2] << 16) | (bytes[i + 3] << 24));
    c =
      t[1792 + (low & 0xff)] ^ t[1536 + ((low >>> 8) & 0xff)] ^ t[1280 + ((low >>> 16) & 0xff)] ^ t[1024 + (low >>> 24)] ^
      t[768 + bytes[i + 4]] ^ t[512 + bytes[i + 5]] ^ t[256 + bytes[i + 6]] ^ t[bytes[i + 7]];
  }
  for (; i < bytes.length; i++) c = t[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

/** A checksum the way the manifest writes it: eight hexadecimal digits. */
export const crcText = (crc: number): string => crc.toString(16).padStart(8, '0');

/** Read at once. Big enough to be fast, small enough to cancel and to stay out of memory. */
const SLICE_BYTES = 4 * 1024 * 1024;

/** What one pass over the content finds out. */
export interface Digest {
  crc32: number;
  /** The first bytes, which tell a JPG from a PNG. */
  head: Uint8Array;
}

/** Read the content once, a slice at a time, without ever holding all of it. */
export async function digestBytes(source: ByteSource, signal?: AbortSignal): Promise<Digest> {
  let crc = 0;
  let head = new Uint8Array(0);
  for (let at = 0; at < source.size; at += SLICE_BYTES) {
    stopIfCancelled(signal);
    const bytes = new Uint8Array(await source.slice(at, at + SLICE_BYTES).arrayBuffer());
    if (at === 0) head = bytes.slice(0, 16);
    crc = crc32(bytes, crc);
  }
  return { crc32: crc, head };
}
