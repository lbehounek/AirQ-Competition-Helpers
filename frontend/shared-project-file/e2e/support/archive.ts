/** What is inside a saved competition, in a form two files can be compared by. */
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { listZip, readZipEntry } from '../../src/zipReader';

/**
 * From the package the tests are run in. Not from this file: Playwright loads it once as
 * an ES module and once as CommonJS, and they have no common way to ask for the folder.
 */
const fixture = (name: string) => path.resolve('../shared-project-file/__tests__/fixtures', name);

/**
 * One competition as each platform has saved it: a rally with a route and seven photos.
 *
 * The web tests and the Electron tests run on different computers in CI, so each side
 * opens the committed file of the other one and must save an equal one itself. With
 * PROJECT_FILE_EXCHANGE set to a folder, they open what the other side has saved just now.
 */
export const SAMPLE = fixture('format-1.zip');
const exchange = process.env.PROJECT_FILE_EXCHANGE;
export function savedBy(platform: 'web' | 'windows'): string {
  const fresh = exchange && path.join(exchange, `${platform}.zip`);
  if (fresh && fs.existsSync(fresh)) return fresh;
  return platform === 'web' ? SAMPLE : fixture('format-1.windows.zip');
}
/** Leave a saved file for the tests of the other platform. */
export function handOver(platform: 'web' | 'windows', file: string): void {
  if (exchange) fs.copyFileSync(file, path.join(exchange, `${platform}.zip`));
}
/** A competition with two variants of its course, in format 3. */
export const WITH_VARIANTS = fixture('format-3.zip');
export const SAMPLE_NAME = 'Rallye „Žďár“ 1/2 "finále"';

export interface Archive {
  name: string;
  discipline?: string;
  /** The sheets with their order, letters, crops and layout. */
  editor: { layoutMode?: string; sets: Record<'set1' | 'set2', { title: string; photos: unknown[] }> };
  map: unknown;
  route: string | null;
  /** Variants of the course; null without any. */
  variants: unknown;
  /** Checksum of every photo by its path. */
  photos: Record<string, string>;
}

/** Read a saved competition; when and by what it was saved is left out. */
export async function readArchive(file: string | Buffer): Promise<Archive> {
  const zip = new Blob([new Uint8Array(typeof file === 'string' ? fs.readFileSync(file) : file)]);
  const contents = new Map<string, Buffer>();
  for (const entry of await listZip(zip)) {
    const { bytes } = await readZipEntry(zip, entry, { limit: 1e9, budget: { left: 1e9 } });
    contents.set(entry.name, Buffer.from(await bytes.arrayBuffer()));
  }
  const json = (name: string) => JSON.parse(contents.get(name)!.toString('utf8'));
  const { name, discipline } = json('manifest.json');
  const photos = [...contents].filter(([entry]) => entry.startsWith('photos/'));
  return {
    name,
    discipline,
    editor: json('editor.json'),
    map: json('map.json'),
    route: contents.get('route/original.kml')?.toString('utf8') ?? null,
    variants: contents.has('variants.json') ? json('variants.json') : null,
    photos: Object.fromEntries(photos.map(([entry, bytes]) => [entry, createHash('sha256').update(bytes).digest('hex')]).sort()),
  };
}
