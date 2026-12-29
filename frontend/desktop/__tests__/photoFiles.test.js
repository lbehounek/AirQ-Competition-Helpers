// Photo files on their way from the disk to the editor, over the real main process.
//
// Regressions of 2026-12-29: LPH-N10 (the window for choosing photos cut the selection
// to the number of free places without a word) and LPH-12 / UX-03 (files that could
// not be used were lost, or came back without a reason).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as sharedRules from '../../shared-storage/src/photoFileRules.ts';
import { startMainProcess } from './support/mainProcess.js';

const photoFiles = createRequire(import.meta.url)('../lib/photoFiles');

const JPEG = [0xff, 0xd8, 0xff, 0xe0];
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const HEIC = [...Buffer.from('\0\0\0\x18ftypheic')];

let folder;
let main;
let bridge;

/** A file in the folder; `size` is reached without writing the bytes. */
function put(name, bytes, size) {
  const file = path.join(folder, name);
  fs.writeFileSync(file, Buffer.from(bytes));
  if (size) fs.truncateSync(file, size);
  return file;
}
/** The user chooses these files; returns what the page gets. */
function choose(filePaths) {
  main.user.pickFolder = async (options) => { choose.options = options; return { canceled: false, filePaths }; };
  return bridge.openPhotos();
}

beforeEach(async () => {
  folder = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-photos-'));
  main = await startMainProcess({ userData: path.join(folder, 'data'), resourcesPath: folder });
  bridge = main.bridge();
  vi.spyOn(console, 'debug').mockImplementation(() => {});
});
afterEach(() => { vi.restoreAllMocks(); });

describe('choosing photos in the native window (LPH-N10, 2026-12-29)', () => {
  it('returns every chosen file, whatever the page asks for', async () => {
    const files = Array.from({ length: 12 }, (_, i) => put(`a${i}.jpg`, JPEG));
    main.user.pickFolder = async () => ({ canceled: false, filePaths: files });
    // The second argument is what the page used to send: the number of free places.
    await expect(main.invoke('open-photos', undefined, 9)).resolves.toEqual({ paths: files, omitted: [] });
  });

  it('names the files above the limit of 200', async () => {
    const files = Array.from({ length: 203 }, (_, i) => path.join(folder, `a${i}.jpg`));
    const { paths, omitted } = await choose(files);
    expect(paths).toHaveLength(200);
    expect(omitted).toEqual(files.slice(200));
  });

  it('offers all files too, so that a HEIC photo is not just invisible', async () => {
    await choose([]);
    expect(choose.options.filters).toEqual([
      { name: 'Fotky (JPG, PNG)', extensions: ['jpg', 'jpeg', 'png'] },
      { name: 'Všechny soubory', extensions: ['*'] },
    ]);
  });
});

describe('reading a chosen file (UX-03, 2026-12-29)', () => {
  it('hands over a photo, recognised by its content when the name does not say so', async () => {
    const files = [put('a.JPG', JPEG), put('b.jfif', JPEG), put('bez_pripony', PNG), put('c.jpg', PNG)];
    await choose(files);
    const read = await Promise.all(files.map((file) => bridge.readPhotoFile(file)));
    expect(read.map(({ name, mimeType }) => [name, mimeType])).toEqual([
      ['a.JPG', 'image/jpeg'], ['b.jfif', 'image/jpeg'], ['bez_pripony', 'image/png'], ['c.jpg', 'image/png'],
    ]);
    expect(Buffer.from(read[0].base64, 'base64')).toEqual(Buffer.from(JPEG));
  });

  const refusals = () => [
    [put('velka.jpg', JPEG, 20 * 1024 * 1024 + 1), 'too-large'],
    [put('IMG_1.HEIC', HEIC), 'unsupported'],
    [put('poznamky.txt', [65]), 'unsupported'],
    [put('prazdna.jpg', []), 'empty'],
    [path.join(folder, 'smazana.jpg'), 'unreadable'],
  ];

  it('says why it does not hand over the others', async () => {
    const files = refusals();
    await choose(files.map(([file]) => file));
    for (const [file, refused] of files) await expect(bridge.readPhotoFile(file)).resolves.toEqual({ refused });
  });

  it('gives the same reasons for files copied to the clipboard, and drops none', async () => {
    const files = refusals();
    const good = Array.from({ length: 201 }, (_, i) => put(`a${i}.jpg`, JPEG));
    main.copyFiles([...files.map(([file]) => file), ...good]);
    const { paths, rejected } = await bridge.readClipboardPhotos();
    expect(paths).toEqual(good.slice(0, 200));
    expect(rejected).toEqual([
      ...files.map(([file, reason]) => ({ path: file, reason })),
      { path: good[200], reason: 'too-many' },
    ]);
  });

  it('a copied picture that is too large is refused, not "nothing to paste"', async () => {
    main.clipboard.readImage = () => ({ isEmpty: () => false, toPNG: () => Buffer.alloc(20 * 1024 * 1024 + 1) });
    await expect(bridge.readClipboardPhotos()).resolves.toMatchObject({
      kind: 'paths', paths: [], rejected: [{ path: expect.stringMatching(/^pasted-.*\.png$/), reason: 'too-large' }],
    });
  });

  it('still reads nothing the user did not choose, and follows no link', async () => {
    const secret = put('tajne.jpg', JPEG);
    const link = path.join(folder, 'odkaz.jpg');
    fs.symlinkSync(secret, link);
    await choose([link]);
    await expect(bridge.readPhotoFile(secret)).rejects.toThrow('not in allowlist');
    await expect(bridge.readPhotoFile(link)).resolves.toEqual({ refused: 'unreadable' });
  });
});

it('the main process and the pages have the same rules', () => {
  expect(photoFiles.MAX_PHOTO_BYTES).toBe(sharedRules.MAX_PHOTO_BYTES);
  for (const head of [JPEG, PNG, HEIC, PNG.slice(0, 5), [0xff, 0xd8], [], [0x52, 0x49, 0x46, 0x46]]) {
    const format = sharedRules.sniffPhotoFormat(new Uint8Array(head));
    expect(photoFiles.photoTypeOf(Buffer.from(head))).toBe(format && format !== 'heic' ? `image/${format}` : null);
  }
});
