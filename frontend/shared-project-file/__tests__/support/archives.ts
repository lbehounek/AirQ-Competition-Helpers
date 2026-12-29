/** ZIP files the way other programs make them, and the way an attacker would. */
import zlib from 'node:zlib';

export interface ArchiveEntry {
  name: string;
  data: Uint8Array | string;
  /** Packed, as every program does it by itself. */
  deflate?: boolean;
  /** Sizes behind the content instead of in front of it, as macOS writes them. */
  descriptor?: boolean;
  /** Sizes and offset in a ZIP64 field, as OneDrive writes them. */
  zip64?: boolean;
  /** Lies told in the directory. */
  claim?: { size?: number; compressedSize?: number; crc32?: number; offset?: number; method?: number; flags?: number };
}

const bytesOf = (data: Uint8Array | string): Buffer => Buffer.from(typeof data === 'string' ? Buffer.from(data) : data);

/** Build an archive; `endRecord` changes the numbers at its end. */
export function archive(
  entries: readonly ArchiveEntry[],
  { comment = '', zip64 = false, endRecord = {} }: { comment?: string; zip64?: boolean; endRecord?: { count?: number; bytes?: number; offset?: number } } = {},
): Blob {
  const parts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  const push = (buffer: Buffer) => { parts.push(buffer); offset += buffer.length; };

  for (const entry of entries) {
    const name = Buffer.from(entry.name);
    const data = bytesOf(entry.data);
    const packed = entry.deflate ? zlib.deflateRawSync(data) : data;
    const crc = zlib.crc32(data);
    const at = offset;
    const flags = entry.claim?.flags ?? (0x0800 | (entry.descriptor ? 8 : 0));
    const method = entry.claim?.method ?? (entry.deflate ? 8 : 0);

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    if (!entry.descriptor) {
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(packed.length, 18);
      local.writeUInt32LE(data.length, 22);
    }
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(4, 28);
    // An extra field of another length than in the directory, which is quite usual.
    push(Buffer.concat([local, name, Buffer.from([0x99, 0x99, 0, 0]), packed]));
    if (entry.descriptor) {
      const descriptor = Buffer.alloc(16);
      descriptor.writeUInt32LE(0x08074b50, 0);
      descriptor.writeUInt32LE(crc, 4);
      descriptor.writeUInt32LE(packed.length, 8);
      descriptor.writeUInt32LE(data.length, 12);
      push(descriptor);
    }

    const size = entry.claim?.size ?? data.length;
    const compressedSize = entry.claim?.compressedSize ?? packed.length;
    const claimedOffset = entry.claim?.offset ?? at;
    const extra = Buffer.alloc(entry.zip64 ? 28 : 0);
    if (entry.zip64) {
      extra.writeUInt16LE(1, 0);
      extra.writeUInt16LE(24, 2);
      extra.writeBigUInt64LE(BigInt(size), 4);
      extra.writeBigUInt64LE(BigInt(compressedSize), 12);
      extra.writeBigUInt64LE(BigInt(claimedOffset), 20);
    }
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(entry.claim?.crc32 ?? crc, 16);
    central.writeUInt32LE(entry.zip64 ? 0xffffffff : compressedSize, 20);
    central.writeUInt32LE(entry.zip64 ? 0xffffffff : size, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(extra.length, 30);
    central.writeUInt32LE(entry.zip64 ? 0xffffffff : claimedOffset, 42);
    directory.push(central, name, extra);
  }

  const directoryAt = offset;
  for (const buffer of directory) push(buffer);
  const directoryBytes = offset - directoryAt;
  if (zip64) {
    const recordAt = offset;
    const record = Buffer.alloc(56);
    record.writeUInt32LE(0x06064b50, 0);
    record.writeBigUInt64LE(44n, 4);
    record.writeBigUInt64LE(BigInt(entries.length), 24);
    record.writeBigUInt64LE(BigInt(endRecord.count ?? entries.length), 32);
    record.writeBigUInt64LE(BigInt(directoryBytes), 40);
    record.writeBigUInt64LE(BigInt(directoryAt), 48);
    const locator = Buffer.alloc(20);
    locator.writeUInt32LE(0x07064b50, 0);
    locator.writeBigUInt64LE(BigInt(recordAt), 8);
    locator.writeUInt32LE(1, 16);
    push(record);
    push(locator);
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(zip64 ? 0xffff : endRecord.count ?? entries.length, 8);
  end.writeUInt16LE(zip64 ? 0xffff : endRecord.count ?? entries.length, 10);
  end.writeUInt32LE(zip64 ? 0xffffffff : endRecord.bytes ?? directoryBytes, 12);
  end.writeUInt32LE(zip64 ? 0xffffffff : endRecord.offset ?? directoryAt, 16);
  end.writeUInt16LE(Buffer.byteLength(comment), 20);
  push(Buffer.concat([end, Buffer.from(comment)]));
  return new Blob([Buffer.concat(parts)]);
}
