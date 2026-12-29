import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import { afterAll, describe, expect, it, vi } from 'vitest';
import type { ByteSource } from '../src/bytes';
import { crc32, digestBytes } from '../src/crc32';
import { MAX_ENTRIES } from '../src/limits';
import { listZip, readZipEntry, ZipError } from '../src/zipReader';
import { createZip, ZipTooLargeError, type ZipInput } from '../src/zipWriter';
import { archive, type ArchiveEntry } from './support/archives';
import { picture } from './support/competitions';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-zip-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const input = (name: string, data: Uint8Array<ArrayBuffer>): ZipInput => ({ name, data: new Blob([data]), crc32: crc32(data) });

/** All entries unpacked and checked, as `[name, content]`. */
async function unpack(file: ByteSource, limit = 1e6) {
  const budget = { left: 1e8 };
  return Promise.all((await listZip(file)).map(async (entry) => {
    const { bytes } = await readZipEntry(file, entry, { limit, budget });
    return [entry.name, Buffer.from(await bytes.arrayBuffer()).toString('hex')];
  }));
}

/** The kind of problem reading ends with. */
const problemOf = async (run: Promise<unknown>): Promise<string> => {
  const error = await run.then(() => null, (e: unknown) => e);
  expect(error).toBeInstanceOf(ZipError);
  return (error as ZipError).problem;
};

describe('checksum', () => {
  it('is the one ZIP uses, for every length and in pieces', async () => {
    const bytes = picture('jpg', 1, 5000);
    for (const length of [0, 1, 7, 8, 9, 15, 16, 17, 4999, 5000]) {
      expect(crc32(bytes.subarray(0, length))).toBe(zlib.crc32(bytes.subarray(0, length)));
    }
    expect(crc32(bytes.subarray(1234), crc32(bytes.subarray(0, 1234)))).toBe(zlib.crc32(bytes));
  });

  it('of a blob larger than one slice', async () => {
    const bytes = picture('png', 2, 9 * 1024 * 1024 + 3);
    const { crc32: crc, head } = await digestBytes(new Blob([bytes]));
    expect(crc).toBe(zlib.crc32(bytes));
    expect(head).toEqual(bytes.slice(0, 16));
  });
});

describe('writing', () => {
  const entries = [
    input('manifest.json', new TextEncoder().encode('{}')),
    input('photos/a.jpg', picture('jpg', 3)),
    input('složka/Žluťoučký kůň.txt', new Uint8Array(0)),
  ];
  const now = new Date(2026, 11, 29, 17, 5, 42);

  it('can be read back', async () => {
    expect(await unpack(createZip(entries, now))).toEqual(await Promise.all(
      entries.map(async ({ name, data }) => [name, Buffer.from(await data.arrayBuffer()).toString('hex')])));
  });

  it('opens in other programs, with names and time intact', async () => {
    const file = path.join(dir, 'ours.zip');
    fs.writeFileSync(file, Buffer.from(await createZip(entries, now).arrayBuffer()));
    const script = 'import sys,zipfile,json\nz=zipfile.ZipFile(sys.argv[1])\n' +
      'print(json.dumps([z.testzip(),[[i.filename,i.date_time] for i in z.infolist()]]))';
    const [damaged, listed] = JSON.parse(execFileSync('python3', ['-I', '-c', script, file], { encoding: 'utf8' }));
    expect(damaged).toBeNull();
    expect(listed).toEqual(entries.map(({ name }) => [name, [2026, 12, 29, 17, 5, 42]]));
    expect(execFileSync('unzip', ['-t', file], { encoding: 'utf8' })).toContain('No errors detected');
  });

  it('refuses what does not fit, instead of writing a broken archive', () => {
    // Only the size matters, nobody has 5 GB for a test.
    const huge = { name: 'a', data: { size: 5e9 } as Blob, crc32: 0 };
    expect(() => createZip([huge], now)).toThrow(ZipTooLargeError);
    const half = { name: 'a', data: { size: 2.2e9 } as Blob, crc32: 0 };
    expect(() => createZip([half, half], now)).toThrow(ZipTooLargeError);
    expect(() => createZip(Array(MAX_ENTRIES + 1).fill(entries[2]), now)).toThrow(ZipTooLargeError);
  });
});

describe('reading archives of other programs', () => {
  const text = 'x'.repeat(5000);
  const variants: Array<[string, Blob]> = [
    ['packed', archive([{ name: 'a.txt', data: text, deflate: true }])],
    ['sizes behind the content', archive([{ name: 'a.txt', data: text, deflate: true, descriptor: true }])],
    ['stored with sizes behind', archive([{ name: 'a.txt', data: text, descriptor: true }])],
    ['a comment, with a false end inside', archive([{ name: 'a.txt', data: text }], { comment: `Závod PK\u0005\u0006${'-'.repeat(40)}` })],
    ['ZIP64', archive([{ name: 'a.txt', data: text, deflate: true, zip64: true }], { zip64: true })],
  ];
  it.each(variants)('%s', async (_name, file) => {
    expect(await unpack(file)).toEqual([['a.txt', Buffer.from(text).toString('hex')]]);
  });

  it('made by the zip program', async () => {
    const folder = fs.mkdtempSync(path.join(dir, 'z-'));
    fs.writeFileSync(path.join(folder, 'a.txt'), text);
    execFileSync('python3', ['-I', '-m', 'zipfile', '-c', path.join(folder, 'out.zip'), path.join(folder, 'a.txt')]);
    expect(await unpack(new Blob([fs.readFileSync(path.join(folder, 'out.zip'))]))).toEqual([['a.txt', Buffer.from(text).toString('hex')]]);
  });

  it('turns the backslashes of old Windows programs into slashes', async () => {
    expect((await listZip(archive([{ name: 'photos\\a.jpg', data: '' }])))[0].name).toBe('photos/a.jpg');
  });
});

describe('reading damaged and hostile archives', () => {
  const good: ArchiveEntry = { name: 'a.txt', data: 'hello', deflate: true };

  it('something else than a ZIP', async () => {
    expect(await problemOf(listZip(new Blob([picture('jpg', 1)])))).toBe('not-a-zip');
    expect(await problemOf(listZip(new Blob([])))).toBe('not-a-zip');
  });

  it('cut off anywhere', async () => {
    const whole = archive([good, { name: 'b.txt', data: 'world' }]);
    for (let size = 4; size < whole.size; size++) {
      expect(await problemOf(unpack(whole.slice(0, size)))).toBe('damaged');
    }
  });

  it('any single changed byte is found, or changes nothing', async () => {
    const bytes = new Uint8Array(await archive([good]).arrayBuffer());
    const expected = [['a.txt', Buffer.from('hello').toString('hex')]];
    for (let at = 0; at < bytes.length; at++) {
      const changed = bytes.slice();
      changed[at] ^= 0x55;
      const result = await unpack(new Blob([changed])).catch((error: unknown) => {
        expect(error).toBeInstanceOf(ZipError);
        return null;
      });
      // A different name is for the caller to judge; the content may never differ.
      if (result?.length) expect(result[0][1]).toBe(expected[0][1]);
    }
  });

  it.each<[string, Blob]>([
    ['false checksum', archive([{ ...good, claim: { crc32: 1 } }])],
    ['larger than it says', archive([{ ...good, claim: { size: 3 } }])],
    ['smaller than it says', archive([{ ...good, claim: { size: 30 } }])],
    ['unknown method', archive([{ ...good, claim: { method: 12 } }])],
    ['password', archive([{ ...good, claim: { flags: 1 } }])],
    ['content that is not deflate', archive([{ name: 'a', data: 'nonsense', claim: { method: 8 } }])],
    ['content behind the end', archive([{ ...good, claim: { compressedSize: 5e6 } }])],
    ['header elsewhere', archive([{ ...good, claim: { offset: 3 } }])],
    ['directory elsewhere', archive([good], { endRecord: { offset: 5e6 } })],
    ['directory with fewer entries than announced', archive([good], { endRecord: { count: 2 } })],
    ['two entries over the same bytes', archive([good, { ...good, name: 'b.txt', claim: { offset: 0 } }])],
  ])('%s', async (_name, file) => {
    expect(await problemOf(unpack(file))).toBe('damaged');
  });

  it('a bomb is stopped by the bytes that come out, not by what it says', async () => {
    const bomb = archive([{ name: 'a.txt', data: new Uint8Array(50e6), deflate: true, claim: { size: 10 } }]);
    expect(bomb.size).toBeLessThan(100_000);
    const [entry] = await listZip(bomb);
    const budget = { left: 1e8 };
    expect(await problemOf(readZipEntry(bomb, entry, { limit: 1e6, budget }))).toBe('too-large');
    // The limit for everything together holds as well.
    expect(await problemOf(readZipEntry(bomb, entry, { limit: 1e8, budget: { left: 1000 } }))).toBe('too-large');
  });

  it.each([true, false])('what was read of a damaged entry counts into the limit for everything (packed: %s)', async (deflate) => {
    const file = archive([{ name: 'a.txt', data: 'x'.repeat(5000), deflate, claim: { crc32: 1 } }]);
    const [entry] = await listZip(file);
    const budget = { left: 12_000 };
    for (const left of [7000, 2000]) {
      expect(await problemOf(readZipEntry(file, entry, { limit: 1e6, budget }))).toBe('damaged');
      expect(budget.left).toBe(left);
    }
    expect(await problemOf(readZipEntry(file, entry, { limit: 1e6, budget }))).toBe('too-large');
  });

  it('too many entries, before reading them', async () => {
    expect(await problemOf(listZip(archive([good], { endRecord: { count: MAX_ENTRIES + 1 } })))).toBe('too-large');
    expect(await problemOf(listZip(archive([good], { zip64: true, endRecord: { count: 1e12 } })))).toBe('too-large');
  });

  it('a browser that cannot unpack', async () => {
    vi.stubGlobal('DecompressionStream', undefined);
    try {
      expect(await problemOf(unpack(archive([good])))).toBe('unsupported');
      expect(await unpack(archive([{ name: 'a', data: 'x' }]))).toHaveLength(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
