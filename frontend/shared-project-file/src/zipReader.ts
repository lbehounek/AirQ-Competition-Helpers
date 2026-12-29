/**
 * Reads a ZIP that may come from anybody.
 *
 * Tolerant of everything other programs do when they pack a folder again (deflate,
 * data descriptors, ZIP64 fields, a comment). Strict where a header could lie: every
 * offset is checked against the file, and the bytes are counted as they are read.
 */
import { PART_BYTES, streamOf, toBlob, type ByteSource } from './bytes';
import { CancelledError, stopIfCancelled } from './cancel';
import { crc32, digestBytes, type Digest } from './crc32';
import { MAX_ENTRIES } from './limits';

export interface ZipEntry {
  /** As stored, with backslashes turned into slashes. Not checked for safety. */
  name: string;
  method: number;
  encrypted: boolean;
  crc32: number;
  /** Size after unpacking as the directory claims it. */
  size: number;
  compressedSize: number;
  /** Where its local header starts. */
  offset: number;
  /** Length of the stored name; the local header must have the same one. */
  nameBytes: number;
}

/**
 * - `not-a-zip`   something else entirely
 * - `damaged`     a ZIP, but cut off or inconsistent
 * - `too-large`   more entries or bytes than allowed
 * - `unsupported` this browser cannot unpack it
 */
export type ZipProblem = 'not-a-zip' | 'damaged' | 'too-large' | 'unsupported';

export class ZipError extends Error {
  override name = 'ZipError';
  readonly problem: ZipProblem;
  constructor(problem: ZipProblem, message: string) {
    super(message);
    this.problem = problem;
  }
}

const damaged = (message: string) => new ZipError('damaged', message);

const END_BYTES = 22;
const CENTRAL_BYTES = 46;
const LOCAL_BYTES = 30;
/** The longest comment the format allows, so the furthest the end record can be. */
const MAX_COMMENT = 0xffff;
/** A directory entry has about 100 bytes; this leaves room for long names and extras. */
const MAX_DIRECTORY_BYTES = 16 * 1024 * 1024;

const STORED = 0;
const DEFLATED = 8;
const ZIP64_EXTRA = 0x0001;

/** Read part of the file; a part that is not fully there means a cut-off file. */
async function viewAt(file: ByteSource, from: number, length: number): Promise<DataView> {
  if (from < 0 || from + length > file.size) throw damaged('A header points outside the file');
  return new DataView(await file.slice(from, from + length).arrayBuffer());
}

/** A 64-bit number that can really be a position in this file. */
function smallEnough(value: bigint, file: ByteSource): number {
  if (value > BigInt(file.size)) throw damaged('A header points outside the file');
  return Number(value);
}

interface Directory {
  count: number;
  bytes: number;
  offset: number;
}

/** Find the end record, and through it the directory. */
async function findDirectory(file: ByteSource): Promise<Directory> {
  const start = new Uint8Array(await file.slice(0, 4).arrayBuffer());
  if (start[0] !== 0x50 || start[1] !== 0x4b) throw new ZipError('not-a-zip', 'The file is not a ZIP');

  const tailFrom = Math.max(0, file.size - END_BYTES - MAX_COMMENT);
  const tail = await viewAt(file, tailFrom, file.size - tailFrom);
  // From the end, and only where the comment reaches exactly to the end of the file:
  // the comment itself may contain the signature.
  for (let at = tail.byteLength - END_BYTES; at >= 0; at--) {
    if (tail.getUint32(at, true) !== 0x06054b50) continue;
    if (at + END_BYTES + tail.getUint16(at + 20, true) !== tail.byteLength) continue;
    const directory = {
      count: tail.getUint16(at + 10, true),
      bytes: tail.getUint32(at + 12, true),
      offset: tail.getUint32(at + 16, true),
    };
    return (await zip64Directory(file, tailFrom + at)) ?? directory;
  }
  throw damaged('The end of the archive is missing');
}

/**
 * The directory by the ZIP64 records, or null when there are none. Some services
 * (OneDrive for one) write them even for small downloads.
 */
async function zip64Directory(file: ByteSource, endAt: number): Promise<Directory | null> {
  if (endAt < 20) return null;
  const locator = await viewAt(file, endAt - 20, 20);
  if (locator.getUint32(0, true) !== 0x07064b50) return null;
  const record = await viewAt(file, smallEnough(locator.getBigUint64(8, true), file), 56);
  if (record.getUint32(0, true) !== 0x06064b50) throw damaged('The ZIP64 record is missing');
  const count = record.getBigUint64(32, true);
  if (count > BigInt(MAX_ENTRIES)) throw new ZipError('too-large', 'Too many files in the archive');
  return {
    count: Number(count),
    bytes: smallEnough(record.getBigUint64(40, true), file),
    offset: smallEnough(record.getBigUint64(48, true), file),
  };
}

/** Replace the values a 32-bit field could not hold by those of the ZIP64 extra field. */
function applyZip64(entry: ZipEntry, extra: DataView, file: ByteSource): void {
  const full = (value: number) => value === 0xffffffff;
  if (!full(entry.size) && !full(entry.compressedSize) && !full(entry.offset)) return;
  for (let at = 0; at + 4 <= extra.byteLength; ) {
    const length = extra.getUint16(at + 2, true);
    const end = at + 4 + length;
    if (end > extra.byteLength) break;
    if (extra.getUint16(at, true) === ZIP64_EXTRA) {
      let next = at + 4;
      // Only the fields that did not fit are there, always in this order.
      for (const key of ['size', 'compressedSize', 'offset'] as const) {
        if (!full(entry[key])) continue;
        if (next + 8 > end) throw damaged('A ZIP64 field is incomplete');
        const value = extra.getBigUint64(next, true);
        // The unpacked size may honestly exceed the file; the reader has its own limit.
        entry[key] = key === 'size' ? Number(value) : smallEnough(value, file);
        next += 8;
      }
      return;
    }
    at = end;
  }
  throw damaged('A ZIP64 field is missing');
}

/**
 * List what the archive contains. Reads only its directory, no content.
 * Rejects with a `ZipError`, or with the browser's error when the file cannot be read.
 */
export async function listZip(file: ByteSource): Promise<ZipEntry[]> {
  const directory = await findDirectory(file);
  if (directory.count > MAX_ENTRIES || directory.bytes > MAX_DIRECTORY_BYTES) {
    throw new ZipError('too-large', 'Too many files in the archive');
  }
  const view = await viewAt(file, directory.offset, directory.bytes);
  const entries: ZipEntry[] = [];
  let at = 0;
  for (let n = 0; n < directory.count; n++) {
    if (at + CENTRAL_BYTES > view.byteLength || view.getUint32(at, true) !== 0x02014b50) {
      throw damaged('The directory of the archive is incomplete');
    }
    const flags = view.getUint16(at + 8, true);
    const nameBytes = view.getUint16(at + 28, true);
    const extraBytes = view.getUint16(at + 30, true);
    const end = at + CENTRAL_BYTES + nameBytes + extraBytes + view.getUint16(at + 32, true);
    if (end > view.byteLength) throw damaged('The directory of the archive is incomplete');
    const nameAt = view.byteOffset + at + CENTRAL_BYTES;
    const name = new Uint8Array(view.buffer, nameAt, nameBytes);
    const entry: ZipEntry = {
      // Without the flag the code page is unknown. Our own names are plain ASCII, and a
      // folder around them only has to come out the same for each entry.
      name: new TextDecoder(flags & 0x0800 ? 'utf-8' : 'windows-1252').decode(name).replaceAll('\\', '/'),
      method: view.getUint16(at + 10, true),
      encrypted: (flags & 1) !== 0,
      crc32: view.getUint32(at + 16, true),
      compressedSize: view.getUint32(at + 20, true),
      size: view.getUint32(at + 24, true),
      offset: view.getUint32(at + 42, true),
      nameBytes,
    };
    applyZip64(entry, new DataView(view.buffer, nameAt + nameBytes, extraBytes), file);
    entries.push(entry);
    at = end;
  }
  refuseOverlaps(entries, directory.offset);
  return entries;
}

/**
 * Refuse entries that share bytes. Real archives never do; it is how a small file is
 * made to unpack into an enormous one without looking compressed.
 */
function refuseOverlaps(entries: readonly ZipEntry[], limit: number): void {
  let previousEnd = 0;
  for (const entry of [...entries].sort((a, b) => a.offset - b.offset)) {
    if (entry.offset < previousEnd) throw damaged('Two files of the archive overlap');
    // At least this long; extra fields of the local header only add to it.
    previousEnd = entry.offset + LOCAL_BYTES + entry.nameBytes + entry.compressedSize;
    if (previousEnd > limit) throw damaged('A file of the archive is cut off');
  }
}

/** The packed bytes of an entry, as a reference into the file. */
async function packedBytes(file: ByteSource, entry: ZipEntry): Promise<ByteSource> {
  if (entry.encrypted) throw damaged('The archive is protected by a password');
  const header = await viewAt(file, entry.offset, LOCAL_BYTES);
  // The sizes in this header are 0 when a data descriptor follows, so only what has to
  // agree in every archive is compared.
  if (
    header.getUint32(0, true) !== 0x04034b50 ||
    header.getUint16(8, true) !== entry.method ||
    header.getUint16(26, true) !== entry.nameBytes
  ) {
    throw damaged(`The header of ${entry.name} does not match the directory`);
  }
  const from = entry.offset + LOCAL_BYTES + entry.nameBytes + header.getUint16(28, true);
  if (from + entry.compressedSize > file.size) throw damaged('A file of the archive is cut off');
  return file.slice(from, from + entry.compressedSize);
}

/** Bytes that may still be read, shared by all entries of one archive. */
export interface ReadBudget {
  left: number;
}

/** A failure of the file itself, not of its content: moved, changed, card pulled out. */
export const isFileReadError = (error: unknown): boolean =>
  ['NotReadableError', 'NotFoundError', 'SecurityError'].includes((error as { name?: string } | null)?.name ?? '');

/**
 * Unpack through the browser. Stops at the first byte over `limit` or over `budget`,
 * whatever size the archive promised. Every byte that came out is taken from `budget`
 * at once, so the work on an entry that turns out to be damaged counts as well.
 */
async function inflate(packed: ByteSource, limit: number, budget: ReadBudget, signal: AbortSignal | undefined): Promise<{ blob: Blob } & Digest> {
  let stream: ReadableStream<Uint8Array<ArrayBuffer>>;
  try {
    stream = streamOf(packed).pipeThrough(new DecompressionStream('deflate-raw'));
  } catch {
    throw new ZipError('unsupported', 'This browser cannot unpack the archive');
  }
  const reader = stream.getReader();
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let size = 0;
  let crc = 0;
  try {
    for (;;) {
      stopIfCancelled(signal);
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      budget.left -= value.length;
      if (size > limit || budget.left < 0) throw new ZipError('too-large', 'The content is larger than allowed');
      crc = crc32(value, crc);
      chunks.push(value);
    }
  } catch (error) {
    reader.cancel().catch(() => {}); // the first error is the one to report
    if (error instanceof ZipError || error instanceof CancelledError || isFileReadError(error)) throw error;
    throw damaged(`The content cannot be unpacked: ${String(error)}`);
  }
  const blob = new Blob(chunks);
  return { blob, crc32: crc, head: new Uint8Array(await blob.slice(0, 16).arrayBuffer()) };
}

/**
 * Read one entry completely and check it against its checksum. `limit` is the most
 * bytes it may have. Every byte read is counted into `budget`, also of a damaged entry:
 * otherwise a small file could keep the app unpacking for as long as it likes.
 */
export async function readZipEntry(
  file: ByteSource,
  entry: ZipEntry,
  { limit, budget, signal }: { limit: number; budget: ReadBudget; signal?: AbortSignal },
): Promise<{ bytes: ByteSource } & Digest> {
  const packed = await packedBytes(file, entry);
  let content: { bytes: ByteSource } & Digest;
  if (entry.method === STORED) {
    if (packed.size > Math.min(limit, budget.left)) throw new ZipError('too-large', `${entry.name} is larger than allowed`);
    budget.left -= packed.size;
    content = { bytes: packed, ...(await digestBytes(packed, signal)) };
  } else if (entry.method === DEFLATED) {
    const { blob, ...digest } = await inflate(packed, limit, budget, signal);
    content = { bytes: blob, ...digest };
  } else {
    throw damaged(`${entry.name} is packed by an unknown method`);
  }
  if (content.bytes.size !== entry.size || content.crc32 !== entry.crc32) {
    throw damaged(`${entry.name} does not match its checksum`);
  }
  return content;
}

/** Content of an entry that `readZipEntry` has already checked. Reads as little as possible. */
export async function zipEntryBlob(file: ByteSource, entry: ZipEntry, signal?: AbortSignal): Promise<Blob> {
  const packed = await packedBytes(file, entry);
  return entry.method === STORED ? toBlob(packed) : (await inflate(packed, entry.size, { left: entry.size }, signal)).blob;
}

/**
 * After a failure: does the file still hold this entry? Reads all of its bytes, because a
 * bad sector may be anywhere in them. False when the file was moved, deleted or replaced.
 */
export async function canReadEntry(file: ByteSource, entry: ZipEntry): Promise<boolean> {
  try {
    const packed = await packedBytes(file, entry);
    for (let at = 0; at < packed.size; at += PART_BYTES) await packed.slice(at, Math.min(at + PART_BYTES, packed.size)).arrayBuffer();
    return true;
  } catch {
    return false;
  }
}
