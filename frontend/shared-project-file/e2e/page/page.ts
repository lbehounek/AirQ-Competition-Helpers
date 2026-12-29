/**
 * The package in a real browser, without any screen. The tests call `projectFile` and
 * save and choose files the way the apps will: by a download and a file input.
 */
import { loadCompetitionsIndex } from '@airq/competitions';
import { initStorage, type DirectoryHandle, type SafeReadStorage } from '@airq/shared-storage';
import { checkProjectFile, cleanUpInterruptedOpenings, openProject, saveProject } from '../../src/index';
import { picture, precision, rally, store } from '../../__tests__/support/competitions';

const storage: SafeReadStorage = await initStorage();

/** Give a finished file to the browser as a download. */
function download(file: Blob, name: string): void {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
}

/** Every file below a directory: JSON parsed, of the rest the size and a checksum. */
async function files(dir: DirectoryHandle, prefix = ''): Promise<Record<string, unknown>> {
  const result: Record<string, unknown> = {};
  for (const { name, isDirectory } of await storage.listDirectory(dir)) {
    if (isDirectory) Object.assign(result, await files(await storage.getDirectoryHandle(dir, name), `${prefix}${name}/`));
    else if (name.endsWith('.json')) result[prefix + name] = await storage.readJSON(dir, name);
    else {
      const bytes = await (await storage.getPhotoBlob(dir, name)).arrayBuffer();
      const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
      result[prefix + name] = `${bytes.byteLength} ${Array.from(hash, (b) => b.toString(16).padStart(2, '0')).join('')}`;
    }
  }
  return result;
}

const chosen = (): File => (document.querySelector('#file') as HTMLInputElement).files![0];

const projectFile = {
  storeBoth: () => store(storage, rally(), precision()),

  allFiles: async () => files((await storage.init()).root),

  /** Save a competition as a download; the result without the file itself. */
  async save(id: string) {
    const started = performance.now();
    const result = await saveProject(storage, id, { savedBy: { platform: 'web', appVersion: 'e2e' } });
    if (result.status !== 'saved') return result;
    const { file, ...rest } = result;
    const ms = performance.now() - started;
    download(file as Blob, result.fileName);
    return { ...rest, bytes: file.size, ms };
  },

  /** Open the chosen file; `cancelAt` stops after that many written photos. */
  async open({ cancelAt }: { cancelAt?: number } = {}) {
    const started = performance.now();
    const checked = await checkProjectFile(chosen());
    const checkMs = performance.now() - started;
    if (checked.status !== 'ok') return checked;
    const controller = new AbortController();
    const result = await openProject(storage, checked.project, {
      fallbackName: 'Soutěž',
      signal: controller.signal,
      onProgress: ({ done }) => { if (done === cancelAt) controller.abort(); },
    });
    return { ...result, checkMs, writeMs: performance.now() - started - checkMs };
  },

  cleanUp: () => cleanUpInterruptedOpenings(storage),

  /** Load the list as the start page does, which may rebuild it from the folders. */
  async list() {
    const { root } = await storage.init();
    const competitionsDir = await storage.getDirectoryHandle(root, 'competitions', { create: true });
    return (await loadCompetitionsIndex(storage, { root, competitionsDir })).index.competitions;
  },

  /** Fill a competition with `count` photos of `megabytes` each, for the measurement. */
  async storeLarge(count: number, megabytes: number): Promise<string> {
    const small = rally();
    const ids = Array.from({ length: count }, (_, i) => `photo-1767000000000-large${i}`);
    const noGpsPhotos = ids.map((photoId) => ({ photoId, filename: `${photoId}.jpg` }));
    await store(storage, { ...small, map: { ...small.map, noGpsPhotos } });
    const { root } = await storage.init();
    const dir = await storage.getDirectoryHandle(await storage.getDirectoryHandle(root, 'competitions'), small.entry.id);
    const photos = await storage.getDirectoryHandle(dir, 'photos');
    // Content that repeats inside one photo, but is different in each.
    const head = picture('jpg', 1, 64);
    for (const [i, id] of ids.entries()) {
      const part = picture('jpg', i + 1, 1024 * 1024);
      await storage.savePhotoFile(photos, id, new File([head, ...Array(megabytes).fill(part)], id, { type: 'image/jpeg' }));
    }
    return small.entry.id;
  },
};

declare global {
  interface Window { projectFile: typeof projectFile }
}
window.projectFile = projectFile;
