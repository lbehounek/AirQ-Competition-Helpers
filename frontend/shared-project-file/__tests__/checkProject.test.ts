/** Files that are not what they should be. Each one is a real file going through the whole check. */
import zlib from 'node:zlib';
import { beforeAll, describe, expect, it } from 'vitest';
import { FORMAT_VERSION } from '../src/documents';
import { checkProjectFile, type CheckProjectResult } from '../src/index';
import { listZip, zipEntryBlob } from '../src/zipReader';
import { archive, type ArchiveEntry } from './support/archives';
import { BACKENDS } from './support/backends';
import { picture, rally, store } from './support/competitions';
import { as, save } from './support/results';

const SHARED = 'photos/pm-11111111-2222-3333-4444-555555555555.jpg';

let file: Blob;
/** The saved rally as separate files, to be put together differently. */
let good: Array<{ name: string; data: Uint8Array }>;

beforeAll(async () => {
  const backend = BACKENDS[0].create();
  await store(backend.storage, rally());
  ({ file } = await save(backend.storage, rally().entry.id));
  good = await Promise.all((await listZip(file)).map(async (entry) => ({
    name: entry.name,
    data: new Uint8Array(await (await zipEntryBlob(file, entry)).arrayBuffer()),
  })));
  backend.dispose();
});

const status = async (blob: Blob): Promise<CheckProjectResult['status']> => (await checkProjectFile(blob)).status;

const json = (name: string): Record<string, any> => JSON.parse(Buffer.from(good.find((f) => f.name === name)!.data).toString());

/**
 * The project with some files replaced (or removed by null). The manifest is adjusted
 * to them, as somebody who edits a project on purpose would do, unless `honest` is off.
 */
function changed(files: Record<string, Uint8Array | string | object | null>, { honest = true, manifest = {} as object } = {}): Blob {
  const bytes = (value: Uint8Array | string | object) =>
    (value instanceof Uint8Array ? value : Buffer.from(typeof value === 'string' ? value : JSON.stringify(value)));
  const all = new Map<string, Uint8Array>(good.map(({ name, data }) => [name, data]));
  for (const [name, value] of Object.entries(files)) {
    if (value === null) all.delete(name);
    else all.set(name, bytes(value));
  }
  const listed = honest
    ? [...all].filter(([name]) => name !== 'manifest.json').map(([name, data]) => ({
        path: name, size: data.length, crc32: zlib.crc32(data).toString(16).padStart(8, '0'),
      }))
    : json('manifest.json').files;
  if (!('manifest.json' in files)) all.set('manifest.json', bytes({ ...json('manifest.json'), files: listed, ...manifest }));
  return archive([...all].map(([name, data]) => ({ name, data })));
}

describe('packed again by another program', () => {
  const again = (change: (entry: ArchiveEntry) => ArchiveEntry, extra: ArchiveEntry[] = []) =>
    archive([...extra, ...good.map(({ name, data }) => change({ name, data, deflate: true }))], { comment: 'packed by a friend' });

  it.each<[string, () => Blob]>([
    ['packed with compression', () => again((e) => e)],
    ['sizes behind the content', () => again((e) => ({ ...e, descriptor: true }))],
    ['a folder around it', () => again((e) => ({ ...e, name: `Závod 2026/${e.name}` }), [{ name: 'Závod 2026/', data: '' }])],
    ['a Mac', () => again((e) => ({ ...e, name: `Závod/${e.name}`, descriptor: true }), [
      { name: 'Závod/.DS_Store', data: 'x' },
      { name: '__MACOSX/Závod/._manifest.json', data: 'x' },
      { name: '__MACOSX/Závod/photos/._a.jpg', data: 'x' },
    ])],
    ['an old Windows', () => again((e) => ({ ...e, name: `Závod\\${e.name.replaceAll('/', '\\')}` }), [{ name: 'Závod\\Thumbs.db', data: 'x' }])],
    ['a Mac, a folder with an icon of its own', () => again((e) => ({ ...e, name: `Závod/${e.name}` }), [{ name: 'Závod/Icon\r', data: '' }])],
    ['a command line, with ./ in front', () => again((e) => ({ ...e, name: `./${e.name}` }))],
    ['with a note added', () => again((e) => e, [{ name: 'poznámka.txt', data: 'pro Petra' }, { name: 'old/manifest.json', data: '{}' }])],
  ])('%s', async (_name, make) => {
    const { project } = as(await checkProjectFile(make()), 'ok');
    expect(project).toMatchObject({ name: rally().entry.name, photoCount: 7, photoProblems: [] });
  });

  it('a note inside the folder stays harmless', async () => {
    expect(await status(changed({ 'photos/README': 'x', 'evil.html': '<script>' }))).toBe('ok');
  });
});

describe('not a saved competition', () => {
  it.each<[string, () => Blob]>([
    ['a picture', () => new Blob([picture('jpg', 1)])],
    ['a text', () => new Blob(['<kml/>'])],
    ['another ZIP', () => archive([{ name: 'a.txt', data: 'x' }])],
    ['an empty ZIP', () => new Blob([Buffer.from('504b0506'.padEnd(44, '0'), 'hex')])],
    ['a browser extension', () => changed({ 'manifest.json': { manifest_version: 3, name: 'x' } })],
    ['a manifest that is only a value', () => changed({ 'manifest.json': 'null' })],
    ['two competitions in one ZIP', () => archive(['a', 'b'].flatMap((dir) => good.map(({ name, data }) => ({ name: `${dir}/${name}`, data }))))],
    ['a competition two folders deep', () => archive(good.map(({ name, data }) => ({ name: `a/b/${name}`, data })))],
  ])('%s', async (_name, make) => {
    expect(await status(make())).toBe('not-a-project');
  });
});

describe('saved by a newer version', () => {
  it('is said before anything else is judged', async () => {
    const manifest = { format: 'airq-project', formatVersion: FORMAT_VERSION + 1, savedBy: { appVersion: '9.0.0' }, everything: 'else is different' };
    expect(await checkProjectFile(changed({ 'manifest.json': manifest, 'editor.json': null }))).toEqual({
      status: 'newer-format', formatVersion: FORMAT_VERSION + 1, savedBy: '9.0.0',
    });
  });

  /** Change one value deep in a document of the saved rally. */
  const withValue = (name: string, path: string, value: string): Blob => {
    const document = json(name);
    const keys = path.split('.');
    const last = keys.pop()!;
    keys.reduce((at, key) => at[key], document)[last] = value;
    return name === 'manifest.json' ? changed({}, { manifest: document }) : changed({ [name]: document });
  };

  // Version 1 will be on people's computers when the next flag or colour is added, and
  // its reader cannot be changed there. It used to call such a file damaged (2026-12-29).
  it.each([
    ['manifest.json', 'discipline'],
    ['editor.json', 'mode'],
    ['editor.json', 'layoutMode'],
    ['editor.json', 'sets.set1.photos.0.flag'],
    ['editor.json', 'candidates.photos.0.canvasState.labelPosition'],
    ['editor.json', 'sets.set1.photos.0.canvasState.circle.color'],
    ['map.json', 'discipline'],
    ['map.json', 'markers.0.flag'],
    ['map.json', 'markers.0.sheet'],
    ['map.json', 'originalRoute'],
  ])('a value of a closed list it does not know: %s %s', async (name, path) => {
    expect(await checkProjectFile(withValue(name, path, 'brand-new'))).toEqual({ status: 'newer-format', formatVersion: 1, savedBy: '1.2.3' });
  });

  it('a new optional field opens, and is reported', async () => {
    const editor = { ...json('editor.json'), brandNew: 1 };
    const { project } = as(await checkProjectFile(changed({ 'editor.json': editor, 'extra/thing.bin': 'x' }, { manifest: { mood: 'good' } })), 'ok');
    expect(project.leftBehind).toEqual(['brandNew', 'mood']);
  });
});

describe('damaged', () => {
  it.each<[string, () => Blob]>([
    ['an empty file', () => new Blob([])],
    ['cut off in the middle', () => file.slice(0, file.size / 2)],
    ['without the last byte', () => file.slice(0, file.size - 1)],
    ['a manifest that is not JSON', () => changed({ 'manifest.json': '{"format": "airq-pro' })],
    ['no version', () => changed({}, { manifest: { formatVersion: '1' } })],
    ['no name', () => changed({}, { manifest: { name: 7 } })],
    ['without the editor it lists', () => changed({ 'editor.json': null }, { honest: false })],
    ['a map changed by hand', () => changed({ 'map.json': json('map.json') as object, 'editor.json': '{}' }, { honest: false })],
    ['an editor that is not JSON', () => changed({ 'editor.json': '{' })],
    ['an editor that is not UTF-8', () => changed({ 'editor.json': new Uint8Array([0x22, 0xff, 0x22]) })],
    ['an editor of another form', () => changed({ 'editor.json': { sets: [] } })],
    ['nonsense in an optional field', () => changed({ 'editor.json': { ...json('editor.json'), layoutMode: 5 } })],
    ['an infinite number', () => changed({ 'editor.json': JSON.stringify(json('editor.json')).replace('1.37', '1e999') })],
    ['an infinite coordinate', () => changed({ 'map.json': JSON.stringify(json('map.json')).replace('[14.1,49.9,null]', '[1e999,49.9,null]') })],
    ['no content at all', () => changed({ 'editor.json': null, 'map.json': null, 'route/original.kml': null })],
    ['a route the map does not know', () => changed({ 'map.json': { ...json('map.json'), originalRoute: 'none' } })],
    ['one photo in two files', () => changed({ [SHARED.replace('.jpg', '.png')]: picture('png', 1) })],
    ['a manifest listing a file twice', () => {
      const { files } = json('manifest.json');
      return changed({}, { manifest: { files: [...files, files[0]] } });
    }],
  ])('%s', async (_name, make) => {
    expect(await status(make())).toBe('damaged');
  });

  it('a file that cannot be read any more', async () => {
    const gone = Object.assign(file.slice(), {
      slice: () => ({ arrayBuffer: async () => { throw new DOMException('gone', 'NotReadableError'); } }),
    });
    expect(await status(gone)).toBe('unreadable');
  });
});

describe('damaged or missing photos', () => {
  it('are listed, and the rest can be opened', async () => {
    const png = 'photos/photo-1767000000004-png.png';
    const original = picture('png', 7);
    const flipped = original.slice();
    flipped[1000] ^= 1;
    const [map, turning] = ['pm-33333333-2222-3333-4444-555555555555', 'pm-22222222-2222-3333-4444-555555555555'];
    const { project } = as(await checkProjectFile(archive(good.flatMap(({ name, data }): ArchiveEntry[] => {
      if (name === SHARED) return [];
      if (name === png) return [{ name, data: flipped }]; // whole, but another picture
      if (name.includes(map)) return [{ name, data, claim: { crc32: 1 } }];
      if (name.includes(turning)) return [{ name, data: 'x'.repeat(50), claim: { method: 8 } }];
      return [{ name, data }];
    }))), 'ok');
    expect(project.photoCount).toBe(3);
    // Space is needed only for what will be written.
    const texts = good.filter(({ name }) => !name.startsWith('photos/')).reduce((sum, { data }) => sum + data.length, 0);
    expect(project.totalBytes).toBe(texts + 3 * 3000);
    expect(Object.fromEntries(project.photoProblems.map(({ photoId, reason }) => [photoId, reason]))).toEqual({
      'pm-11111111-2222-3333-4444-555555555555': 'missing',
      [turning]: 'damaged',
      [map]: 'damaged',
      'photo-1767000000004-png': 'damaged',
    });
  });

  it('something else in place of a photo', async () => {
    const { project } = as(await checkProjectFile(changed({ [SHARED]: '<svg onload="alert(1)"/>' })), 'ok');
    expect(project.photoProblems).toEqual([
      { photoId: 'pm-11111111-2222-3333-4444-555555555555', filename: 'pm-11111111-2222-3333-4444-555555555555.JPG', reason: 'not-a-photo' },
    ]);
  });
});

describe('hostile', () => {
  it.each(['../../evil.js', '/etc/passwd', 'C:/Windows/x', 'photos/../../x', '..\\..\\evil.js', 'a\u0000b'])('a path leading out: %j', async (name) => {
    expect(await status(archive([...good, { name, data: 'x' }]))).toBe('damaged');
  });

  it.each(['../x', '..', 'a/b', 'a.b', 'con', 'NUL', 'thumbs', '', 'x'.repeat(101), '__proto__/x'])('a photo id that is no name of a file: %j', async (id) => {
    const editor = json('editor.json');
    editor.candidates.photos[0].id = id;
    expect(await status(changed({ 'editor.json': editor }))).toBe('damaged');
  });

  it('two entries of one name, also when only the case differs', async () => {
    const manifest = good[0];
    expect(await status(archive([...good, manifest]))).toBe('damaged');
    expect(await status(archive([...good, { name: SHARED.toUpperCase(), data: 'x' }]))).toBe('damaged');
  });

  it('a bomb in every place', async () => {
    const zeros = new Uint8Array(70 * 1024 * 1024);
    for (const name of ['manifest.json', 'editor.json', 'map.json', 'route/original.kml']) {
      const bomb = archive(good.map((f) => (f.name === name ? { name, data: zeros, deflate: true, claim: { size: 100 } } : f)));
      expect(bomb.size).toBeLessThan(500_000);
      expect(await status(bomb)).toBe('too-large');
    }
  });

  it('a bomb that pretends to be a photo', async () => {
    const data = new Uint8Array(201 * 1024 * 1024);
    data.set([0xff, 0xd8, 0xff]);
    const bomb = archive(good.map((f) => (f.name === SHARED ? { name: f.name, data, deflate: true, claim: { size: 3000 } } : f)));
    expect(bomb.size).toBeLessThan(500_000);
    expect(await status(bomb)).toBe('too-large');
  });

  it('nesting that would exhaust the stack', async () => {
    const depth = 200_000;
    const map = JSON.stringify({ ...json('map.json'), geojson: 'HERE' }).replace('"HERE"', `{"type":"x","a":${'['.repeat(depth)}${']'.repeat(depth)}}`);
    expect(await status(changed({ 'map.json': map }))).toBe('damaged');
  });

  it('names of built-in properties do nothing', async () => {
    const text = JSON.stringify(json('editor.json')).replace('{', '{"__proto__":{"polluted":true},"constructor":{"prototype":{"polluted":true}},');
    const { project } = as(await checkProjectFile(changed({ 'editor.json': text })), 'ok');
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect((project.content.editor as Record<string, unknown>).polluted).toBeUndefined();
    expect(project.leftBehind).toEqual(['__proto__', 'constructor']);
  });
});

describe('cancel and progress', () => {
  it('stops at every photo', async () => {
    const seen: number[] = [];
    as(await checkProjectFile(file, { onProgress: ({ done, total, phase }) => { expect([phase, total]).toEqual(['checking', 7]); seen.push(done); } }), 'ok');
    expect(seen).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
    for (let stopAt = 0; stopAt < 7; stopAt++) {
      const controller = new AbortController();
      const result = await checkProjectFile(file, {
        signal: controller.signal,
        onProgress: ({ done }) => { if (done === stopAt) controller.abort(); },
      });
      expect(result).toEqual({ status: 'cancelled' });
    }
    expect(await checkProjectFile(file, { signal: AbortSignal.abort() })).toEqual({ status: 'cancelled' });
  });
});
