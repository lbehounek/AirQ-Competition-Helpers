// Dropped folders, 2026-12-29: a folder on a photo or beside the sheets used to be
// ignored, while the same folder on an empty sheet worked.
import { afterEach, describe, expect, it } from 'vitest';
import { checkPhotoFiles } from '../photoImport/checkPhotoFiles';
import { droppedFiles } from '../photoImport/droppedFiles';
import { makeImageFile } from './support/opfsLikeStorage';

type Entry = { name: string; isFile: boolean; isDirectory: boolean };

const fileEntry = (name: string, readable = true): Entry => Object.assign({ name, isFile: true, isDirectory: false }, {
  file: (ok: (file: File) => void, fail: (error: Error) => void) =>
    (readable ? ok(makeImageFile(name)) : fail(new Error('gone'))),
});
/** A folder handed out in parts of two, as Chromium does by a hundred. */
const folderEntry = (name: string, entries: Entry[]): Entry => Object.assign({ name, isFile: false, isDirectory: true }, {
  createReader: () => {
    const left = [...entries];
    return { readEntries: (ok: (part: Entry[]) => void) => ok(left.splice(0, 2)) };
  },
});
const drop = (entries: Entry[]) => droppedFiles({
  items: entries.map((entry) => ({
    kind: 'file', webkitGetAsEntry: () => entry, getAsFile: () => makeImageFile(entry.name),
  })),
} as unknown as DataTransfer);

afterEach(() => window.history.replaceState(null, '', '/'));

describe('droppedFiles', () => {
  it.each([
    ['ul', ['vbt.jpg', 'ob4.jpg', 'ob10.jpg', 'kbt.jpg']],
    ['rally', ['kbt.jpg', 'ob4.jpg', 'ob10.jpg', 'vbt.jpg']],
  ])('a folder in %s is in the order the names say there', async (discipline, order) => {
    window.history.replaceState(null, '', `/?discipline=${discipline}`);
    const files = await drop([folderEntry('OB', ['kbt.jpg', 'ob10.jpg', 'ob4.jpg', 'vbt.jpg'].map(name => fileEntry(name)))]);
    expect(files.map((file) => file.name)).toEqual(order);
  });

  it('takes all files of a folder in the order of their names, without those of the system', async () => {
    const files = await drop([
      fileEntry('z.jpg'),
      folderEntry('Trať', [
        fileEntry('IMG_10.jpg'), fileEntry('IMG_9.jpg'), fileEntry('Thumbs.db'), fileEntry('.DS_Store'),
        folderEntry('dalsi', [fileEntry('a.jpg')]),
      ]),
    ]);
    expect(files.map((file) => file.name)).toEqual(['z.jpg', 'a.jpg', 'IMG_9.jpg', 'IMG_10.jpg']);
  });

  it('a file that cannot be opened is reported, not lost', async () => {
    const files = await drop([folderEntry('Trať', [fileEntry('a.jpg'), fileEntry('b.jpg', false)])]);
    const { photos, refused } = await checkPhotoFiles(files);
    expect(photos.map(({ file }) => file.name)).toEqual(['a.jpg']);
    expect(refused).toEqual([{ name: 'b.jpg', reason: 'unreadable' }]);
  });
});
