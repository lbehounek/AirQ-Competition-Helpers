/**
 * Writes a ZIP without compression.
 *
 * The result is put together from small headers and the ORIGINAL contents, so
 * the photos stay where they are and only their references are combined. Photos do
 * not get smaller by compression anyway.
 */
import { joinBytes, type ByteSource } from './bytes';
import { MAX_ENTRIES, MAX_TOTAL_BYTES } from './limits';

export interface ZipInput {
  /** Path inside the archive, with forward slashes. */
  name: string;
  data: ByteSource;
  /** Checksum of `data`; the caller has already read it once. */
  crc32: number;
}

/** The content does not fit into a plain ZIP: over 4 GB, or too many files. */
export class ZipTooLargeError extends Error {
  override name = 'ZipTooLargeError';
}

/** Bit 11 of the flags: the name is UTF-8, not the old code page of DOS. */
const NAME_IS_UTF8 = 0x0800;
/** Version of the format needed to read it: 2.0, the oldest one all programs know. */
const VERSION = 20;

const LOCAL_HEADER_BYTES = 30;
const CENTRAL_HEADER_BYTES = 46;
const END_BYTES = 22;

/** Local date and time in the packed form ZIP inherited from DOS (2 s steps, from 1980). */
function dosDateTime(at: Date): { date: number; time: number } {
  const year = Math.min(Math.max(at.getFullYear(), 1980), 2107);
  return {
    date: ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
    time: (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1),
  };
}

/** The fields the local and the central header have in common, from `at` on. */
function writeCommonFields(view: DataView, at: number, entry: ZipInput, nameBytes: number, stamp: { date: number; time: number }) {
  view.setUint16(at, VERSION, true);
  view.setUint16(at + 2, NAME_IS_UTF8, true);
  view.setUint16(at + 4, 0, true); // stored
  view.setUint16(at + 6, stamp.time, true);
  view.setUint16(at + 8, stamp.date, true);
  view.setUint32(at + 10, entry.crc32, true);
  view.setUint32(at + 14, entry.data.size, true);
  view.setUint32(at + 18, entry.data.size, true);
  view.setUint16(at + 22, nameBytes, true);
}

/**
 * Combine the entries into one ZIP. Throws `ZipTooLargeError` instead of writing an
 * archive that other programs would read wrongly.
 */
export function createZip(entries: readonly ZipInput[], now: Date): ByteSource {
  if (entries.length > MAX_ENTRIES) {
    throw new ZipTooLargeError(`${entries.length} files are more than ${MAX_ENTRIES}`);
  }
  const stamp = dosDateTime(now);
  const encoder = new TextEncoder();
  const parts: ByteSource[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let directoryBytes = 0;

  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const next = offset + LOCAL_HEADER_BYTES + name.length + entry.data.size;
    if (next > MAX_TOTAL_BYTES) throw new ZipTooLargeError('The archive would be larger than 4 GB');

    const local = new DataView(new ArrayBuffer(LOCAL_HEADER_BYTES));
    local.setUint32(0, 0x04034b50, true);
    writeCommonFields(local, 4, entry, name.length, stamp);
    parts.push(new Blob([local.buffer, name]), entry.data);

    const central = new DataView(new ArrayBuffer(CENTRAL_HEADER_BYTES));
    central.setUint32(0, 0x02014b50, true);
    central.setUint16(4, VERSION, true);
    writeCommonFields(central, 6, entry, name.length, stamp);
    central.setUint32(42, offset, true);
    directory.push(central.buffer, name);

    directoryBytes += CENTRAL_HEADER_BYTES + name.length;
    offset = next;
  }
  if (offset + directoryBytes + END_BYTES > MAX_TOTAL_BYTES) {
    throw new ZipTooLargeError('The archive would be larger than 4 GB');
  }

  const end = new DataView(new ArrayBuffer(END_BYTES));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true);
  end.setUint16(10, entries.length, true);
  end.setUint32(12, directoryBytes, true);
  end.setUint32(16, offset, true);
  return joinBytes([...parts, new Blob([...directory, end.buffer])], 'application/zip');
}
