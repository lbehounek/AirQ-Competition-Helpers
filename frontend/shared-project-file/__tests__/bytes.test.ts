/** Contents that are read in parts through somebody else, as in the Windows app. */
import { describe, expect, it } from 'vitest';
import { joinBytes, PART_BYTES, remoteBytes, streamOf, toBlob, type ByteSource } from '../src/bytes';
import { checkProjectFile, saveProject } from '../src/index';
import { BACKENDS } from './support/backends';
import { rally, store } from './support/competitions';
import { as, open, save, SAVED_AT } from './support/results';

const numbers = (count: number) => Uint8Array.from({ length: count }, (_, i) => (i * 7 + (i >> 8)) & 0xff);
/** The content served in parts; remembers what was asked for. */
function served(bytes: Uint8Array) {
  const asked: Array<[number, number]> = [];
  return { asked, source: remoteBytes(bytes.length, async (from, length) => { asked.push([from, length]); return bytes.slice(from, from + length); }) };
}
const read = async (source: ByteSource) => Buffer.from(await source.arrayBuffer());

describe('remote bytes', () => {
  it('slices like a Blob, also past the end and inside another slice', async () => {
    const bytes = numbers(100);
    const { source } = served(bytes);
    const blob = new Blob([bytes]);
    for (const [from, to] of [[0, 100], [10, 20], [90, 500], [100, 120], [30, 30], [40, 20]]) {
      expect(await read(source.slice(from, to))).toEqual(await read(blob.slice(from, to)));
      expect(source.slice(from, to).size).toBe(blob.slice(from, to).size);
    }
    expect(await read(source.slice(20, 80).slice(5, 500))).toEqual(await read(blob.slice(20, 80).slice(5, 500)));
  });

  it('asks for one part at a time, and for nothing before it is read', async () => {
    const bytes = numbers(2 * PART_BYTES + 5);
    const { source, asked } = served(bytes);
    source.slice(3, 9);
    expect(asked).toEqual([]);
    expect((await read(source)).equals(bytes)).toBe(true); // `toEqual` takes minutes for 16 MB
    expect(asked).toEqual([[0, PART_BYTES], [PART_BYTES, PART_BYTES], [2 * PART_BYTES, 5]]);
  });

  it('a file that got shorter or cannot be read is an error of the file, never zeros', async () => {
    const short = remoteBytes(10, async () => new Uint8Array(4));
    await expect(short.arrayBuffer()).rejects.toMatchObject({ name: 'NotReadableError' });
    const gone = remoteBytes(10, async () => { throw new Error('EBUSY'); });
    await expect(gone.arrayBuffer()).rejects.toMatchObject({ name: 'NotReadableError' });
    expect(await checkProjectFile(gone)).toMatchObject({ status: 'unreadable' });
  });

  it('becomes a real Blob and a stream with the same content', async () => {
    const bytes = numbers(PART_BYTES + 3);
    const { source } = served(bytes);
    expect((await read(await toBlob(source))).equals(bytes)).toBe(true);
    expect(Buffer.from(await new Response(streamOf(source)).arrayBuffer()).equals(bytes)).toBe(true);
  });
});

describe('joined bytes', () => {
  it('are a real Blob when every part is one', () => {
    expect(joinBytes([new Blob(['a']), new Blob(['b'])], 'application/zip')).toBeInstanceOf(Blob);
  });

  it('give the same bytes wherever they are cut', async () => {
    const all = numbers(60);
    const joined = joinBytes([new Blob([all.slice(0, 10)]), served(all.slice(10, 40)).source, new Blob([]), served(all.slice(40)).source], '');
    expect(joined).not.toBeInstanceOf(Blob);
    expect(joined.size).toBe(60);
    for (let from = 0; from <= 60; from += 5) {
      for (let to = from; to <= 65; to += 5) expect(await read(joined.slice(from, to)), `${from}-${to}`).toEqual(Buffer.from(all.slice(from, to)));
    }
  });
});

describe.each(BACKENDS)('a project whose photos are read in parts on $name', ({ create }) => {
  it('is the same file, byte by byte, and opens through parts as well', async () => {
    const { storage, dispose } = create();
    try {
      await store(storage, rally());
      const { id } = rally().entry;
      const whole = await save(storage, id);
      const parts = as(await saveProject(storage, id, {
        savedBy: { platform: 'web', appVersion: '1.2.3' },
        now: SAVED_AT,
        async readPhoto(dir, photoId) {
          return served(new Uint8Array(await (await storage.getPhotoBlob(dir, photoId)).arrayBuffer())).source;
        },
      }), 'saved');
      expect(parts.file).not.toBeInstanceOf(Blob);
      const bytes = await read(parts.file);
      expect(bytes.equals(await read(whole.file))).toBe(true);

      const { competition } = await open(storage, served(new Uint8Array(bytes)).source);
      expect(competition).toMatchObject({ photoCount: 2 });
    } finally {
      dispose();
    }
  });
});
