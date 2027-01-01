/** Looking into a saved file, and changing one document of it the way a later app or an attacker would. */
import zlib from 'node:zlib';
import { listZip, zipEntryBlob } from '../../src/zipReader';
import { archive } from './archives';

/** The entries of a file with their content, in their order. */
export const entriesOf = async (file: Blob): Promise<Array<{ name: string; data: Uint8Array<ArrayBuffer> }>> =>
  Promise.all((await listZip(file)).map(async (entry) => (
    { name: entry.name, data: new Uint8Array(await (await zipEntryBlob(file, entry)).arrayBuffer()) })));

/** One JSON document of a saved file. */
export async function documentOf(file: Blob, name: string): Promise<any> {
  const entry = (await entriesOf(file)).find((e) => e.name === name)!;
  return JSON.parse(Buffer.from(entry.data).toString());
}

/** `file` with other bytes in the document `path`, and a manifest that agrees with them. */
export async function withText(file: Blob, path: string, text: string): Promise<Blob> {
  const data = Buffer.from(text);
  const manifest = await documentOf(file, 'manifest.json');
  Object.assign(manifest.files.find((f: any) => f.path === path), { size: data.length, crc32: zlib.crc32(data).toString(16).padStart(8, '0') });
  const replaced: Record<string, Uint8Array> = { [path]: data, 'manifest.json': Buffer.from(JSON.stringify(manifest)) };
  return archive((await entriesOf(file)).map((entry) => ({ ...entry, data: replaced[entry.name] ?? entry.data })));
}

/** The same with a changed JSON document. */
export async function withDocument(file: Blob, path: string, change: (document: any) => void): Promise<Blob> {
  const document = await documentOf(file, path);
  change(document);
  return withText(file, path, JSON.stringify(document));
}

/** `file` with other values in its manifest, which then no longer has to agree with the rest. */
export async function withManifest(file: Blob, change: object): Promise<Blob> {
  const manifest = Buffer.from(JSON.stringify({ ...(await documentOf(file, 'manifest.json')), ...change }));
  return archive((await entriesOf(file)).map((entry) => (entry.name === 'manifest.json' ? { ...entry, data: manifest } : entry)));
}
