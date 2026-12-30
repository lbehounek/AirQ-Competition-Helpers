/**
 * The limit for everything read from one file, lowered from 4 GB to 5 MB so that a test
 * can reach it. In a file of its own because the limit is replaced for the whole module.
 */
import zlib from 'node:zlib';
import { expect, it, vi } from 'vitest';
import { checkProjectFile } from '../src/index';
import { listZip, zipEntryBlob } from '../src/zipReader';
import { archive } from './support/archives';
import { BACKENDS } from './support/backends';
import { rally, store } from './support/competitions';
import { save } from './support/results';

const MB = 1024 * 1024;
vi.mock('../src/limits', async (original) => ({ ...(await original<object>()), MAX_TOTAL_BYTES: 5 * 1024 * 1024 }));

/** A competition whose tray has `count` photos of 1 MB, each broken at its very end. */
async function withDamagedPhotos(count: number): Promise<Blob> {
  const backend = BACKENDS[0].create();
  await store(backend.storage, rally());
  const { file } = await save(backend.storage, rally().entry.id);
  const files = await Promise.all((await listZip(file)).map(async (entry) => ({
    name: entry.name, data: Buffer.from(await (await zipEntryBlob(file, entry)).arrayBuffer()),
  })));
  backend.dispose();

  const json = (name: string) => JSON.parse(files.find((f) => f.name === name)!.data.toString());
  const [manifest, editor] = [json('manifest.json'), json('editor.json')];
  const ids = Array.from({ length: count }, (_, i) => `bomb-${i}`);
  editor.candidates.photos.push(...ids.map((id) => ({ ...editor.candidates.photos[0], id })));
  const editorData = Buffer.from(JSON.stringify(editor));
  const crc = zlib.crc32(editorData).toString(16).padStart(8, '0');
  manifest.files = [
    ...manifest.files.map((f: { path: string }) => (f.path === 'editor.json' ? { ...f, size: editorData.length, crc32: crc } : f)),
    ...ids.map((id) => ({ path: `photos/${id}.jpg`, size: MB, crc32: '00000000' })),
  ];
  const changed: Record<string, Buffer> = { 'manifest.json': Buffer.from(JSON.stringify(manifest)), 'editor.json': editorData };
  return archive([
    ...files.map(({ name, data }) => ({ name, data: changed[name] ?? data })),
    ...ids.map((id) => ({ name: `photos/${id}.jpg`, data: new Uint8Array(MB), deflate: true, claim: { crc32: 1 } })),
  ]);
}

// Only photos that were whole used to count, so a file of 6 MB kept the app unpacking
// 6 GB and was then even accepted (review of 2026-12-29).
it('damaged photos count into the limit as well', async () => {
  const few = await checkProjectFile(await withDamagedPhotos(3));
  expect(few).toMatchObject({ status: 'ok', project: { photoCount: 7, photoProblems: { length: 3 } } });
  const many = await withDamagedPhotos(20);
  expect(many.size).toBeLessThan(MB);
  expect(await checkProjectFile(many)).toEqual({ status: 'too-large' });
});
