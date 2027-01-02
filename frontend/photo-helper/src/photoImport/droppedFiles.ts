/**
 * The files of a drop, with the contents of dropped folders. One function for every
 * place that takes a drop, so that a folder works the same on a sheet and beside it.
 */

import { followsLaaRules } from '@airq/shared-discipline';
import { resolveDiscipline } from '../utils/parseDiscipline';
import { byName, byPointInName } from '../utils/photoNameOrder';

/** How the files of a dropped folder are ordered by their names. */
type NameOrder = (a: string, b: string) => number;

/** Files a system adds to folders by itself; naming them as refused would only confuse. */
const SYSTEM_FILE = /^(\.|thumbs\.db$|desktop\.ini$)/i;

/** Stand-ins for files the system would not hand over, see `isUnreadableFile`. */
const unreadableFiles = new WeakSet<File>();

/**
 * Whether `file` only stands for one that could not be opened. It goes through the
 * import like the others, so that its name is reported instead of being lost.
 */
export const isUnreadableFile = (file: File): boolean => unreadableFiles.has(file);

/** A stand-in for something in a drop that cannot be opened. */
function unreadableFile(name: string): File {
  const file = new File([], name);
  unreadableFiles.add(file);
  return file;
}

/** All entries of a folder. The browser hands them out in parts, an empty part is the end. */
async function readFolder(folder: FileSystemDirectoryEntry): Promise<FileSystemEntry[]> {
  const reader = folder.createReader();
  const entries: FileSystemEntry[] = [];
  for (;;) {
    const part = await new Promise<FileSystemEntry[]>((resolve, reject) => { reader.readEntries(resolve, reject); });
    if (part.length === 0) return entries;
    entries.push(...part);
  }
}

/** The files behind one entry of a dropped folder, in the given order of names. */
async function filesOf(entry: FileSystemEntry, order: NameOrder): Promise<File[]> {
  try {
    if (entry.isFile) {
      return [await new Promise<File>((resolve, reject) => { (entry as FileSystemFileEntry).file(resolve, reject); })];
    }
    const inside = (await readFolder(entry as FileSystemDirectoryEntry))
      .filter(({ name }) => !SYSTEM_FILE.test(name))
      // On a turning-point sheet the order is the label, so it must not depend on the disk.
      .sort((a, b) => order(a.name, b.name));
    return (await Promise.all(inside.map(inner => filesOf(inner, order)))).flat();
  } catch {
    return [unreadableFile(entry.name)];
  }
}

/**
 * Every file of a drop, in the order it was dropped; the contents of a folder by name as in a
 * file manager, and in ultralights by the points in the names (`byPointInName`).
 */
export async function droppedFiles(
  data: DataTransfer, order: NameOrder = followsLaaRules(resolveDiscipline(window.location.search)) ? byPointInName : byName,
): Promise<File[]> {
  // Read before the first await: the browser empties `data` when the event is over.
  const sources = Array.from(data.items ?? [])
    .filter((item) => item.kind === 'file')
    .map((item) => {
      const entry = item.webkitGetAsEntry?.();
      return entry?.isDirectory ? entry : item.getAsFile();
    })
    .filter((source) => source !== null);
  if (sources.length === 0) return Array.from(data.files ?? []);
  return (await Promise.all(sources.map((source) => (source instanceof File ? [source] : filesOf(source, order))))).flat();
}
