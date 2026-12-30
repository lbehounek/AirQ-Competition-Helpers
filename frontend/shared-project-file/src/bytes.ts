/**
 * Content that is read in parts, wherever it lies.
 *
 * WHY not simply `Blob`: in a browser a `Blob` of a stored photo only refers to the file.
 * The Windows app gets a photo from the main process, and a `Blob` made of it holds the
 * bytes. 100 photos of 8 MB then took 1 GB more memory and 23 s (measured in Electron,
 * 2026-12-29). A type of our own, because passing something that only looks like a
 * `Blob` to the browser would silently store an empty file.
 */
export interface ByteSource {
  readonly size: number;
  slice(from: number, to: number): ByteSource;
  arrayBuffer(): Promise<ArrayBuffer>;
}

/** One message between the page and the main process. Bigger ones are not faster. */
export const PART_BYTES = 8 * 1024 * 1024;

/** Reads `length` bytes from `from`. Rejects when it cannot give all of them. */
export type ReadPart = (from: number, length: number) => Promise<Uint8Array>;

/** Named as a browser names a file that has moved or changed: `unreadable`, never `damaged`. */
const notReadable = (message: string, cause?: unknown) => Object.assign(new Error(message, { cause }), { name: 'NotReadableError' });

/** Content somebody else reads for us, for example the main process of the Windows app. */
export function remoteBytes(size: number, read: ReadPart): ByteSource {
  /** The part `from`–`to` of the whole, cut to its size as `Blob.slice` does. */
  const part = (from: number, to: number): ByteSource => ({
    size: to - from,
    slice: (start, end) => {
      const first = Math.min(from + start, to);
      return part(first, Math.max(first, Math.min(from + end, to)));
    },
    async arrayBuffer() {
      const bytes = new Uint8Array(to - from);
      for (let at = 0; at < bytes.length; at += PART_BYTES) {
        const wanted = Math.min(PART_BYTES, bytes.length - at);
        const got = await read(from + at, wanted).catch((error: unknown) => { throw notReadable(String(error), error); });
        // Shorter means the file was cut meanwhile. Zeros instead of the rest would be
        // taken for its content.
        if (got.length !== wanted) throw notReadable('The file is shorter than it was');
        bytes.set(got, at);
      }
      return bytes.buffer;
    },
  });
  return part(0, size);
}

/** Several contents one after another. A `Blob` when all of them are, so that a browser can download it. */
export function joinBytes(parts: readonly ByteSource[], type: string): ByteSource {
  if (parts.every((part) => part instanceof Blob)) return new Blob([...parts], { type });
  const size = parts.reduce((sum, part) => sum + part.size, 0);
  return {
    size,
    slice(from, to) {
      const wanted: ByteSource[] = [];
      let at = 0;
      for (const part of parts) {
        const start = Math.max(from - at, 0);
        const end = Math.min(to - at, part.size);
        if (start < end) wanted.push(part.slice(start, end));
        at += part.size;
      }
      return joinBytes(wanted, type);
    },
    async arrayBuffer() {
      const bytes = new Uint8Array(size);
      let at = 0;
      for (const part of parts) {
        bytes.set(new Uint8Array(await part.arrayBuffer()), at);
        at += part.size;
      }
      return bytes.buffer;
    },
  };
}

/** The content as a real `Blob`. Reads it, unless it is one already: for single photos only. */
export const toBlob = async (source: ByteSource): Promise<Blob> =>
  (source instanceof Blob ? source : new Blob([await source.arrayBuffer()]));

/** The content as a stream, read only as fast as it is taken. */
export function streamOf(source: ByteSource): ReadableStream<Uint8Array<ArrayBuffer>> {
  if (source instanceof Blob) return source.stream();
  let at = 0;
  return new ReadableStream({
    async pull(controller) {
      if (at >= source.size) return controller.close();
      const end = Math.min(at + PART_BYTES, source.size);
      controller.enqueue(new Uint8Array(await source.slice(at, end).arrayBuffer()));
      at = end;
    },
  });
}
