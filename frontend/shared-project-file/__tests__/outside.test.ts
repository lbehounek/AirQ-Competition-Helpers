/** Where the file goes and what the page may claim about it: "saved" only when it knows. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PART_BYTES } from '../src/bytes';
import { pickOnWindows, writeInBrowser, writeOnWindows, type WriteResult } from '../src/outside';
import type { StartedSave, WrittenPart } from '@airq/shared-platform';
import { windowsPhotoReader, type WindowsBridge } from '../src/windows';

const failWith = (name: string) => Object.assign(new Error(name), { name });
const file = new Blob(['x'.repeat(100)]);
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

/** The browser's window for saving, answered with a file that behaves as `on` says. */
function picker(on: { choose?: Error; write?: Error; before?: string } = {}) {
  const disk = { content: on.before ?? '', removed: false, aborted: false };
  const parts: string[] = [];
  const handle = {
    name: 'vybraný.zip',
    createWritable: async () => ({
      write: async (bytes: Uint8Array) => { if (on.write) throw on.write; parts.push(new TextDecoder().decode(bytes)); },
      close: async () => { disk.content = parts.join(''); },
      abort: async () => { disk.aborted = true; },
    }),
    getFile: async () => new File([disk.content], 'vybraný.zip'),
    remove: async () => { disk.removed = true; },
  };
  const show = vi.fn(async () => { if (on.choose) throw on.choose; return handle; });
  vi.stubGlobal('showSaveFilePicker', show);
  return { disk, show };
}
/** A page that can only download; records what was clicked. */
function downloads() {
  const clicked: string[] = [];
  const createElement = () => {
    const link = {
      click: () => clicked.push((link as { download?: string }).download!), remove: () => {}, addEventListener: () => {},
    };
    return link;
  };
  vi.stubGlobal('document', { createElement, body: { append: () => {} } });
  vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:a');
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.useFakeTimers();
  return clicked;
}

describe('saving from a browser', () => {
  afterEach(() => { vi.useRealTimers(); });

  it('knows that the file is written when it has written it', async () => {
    const { disk, show } = picker();
    const progress: number[] = [];
    expect(await writeInBrowser(file, 'Plzeň.zip', { onProgress: (at) => progress.push(at) })).toEqual({ status: 'written', fileName: 'vybraný.zip' });
    expect(show).toHaveBeenCalledWith(expect.objectContaining({ suggestedName: 'Plzeň.zip' }));
    expect(disk).toMatchObject({ content: 'x'.repeat(100), removed: false });
    expect(progress).toEqual([0, 1]);
  });

  it('only hands a download over, and keeps its address until it starts', async () => {
    const clicked = downloads();
    expect(await writeInBrowser(file, 'Plzeň.zip')).toEqual({ status: 'handed-over', fileName: 'Plzeň.zip' });
    expect(clicked).toEqual(['Plzeň.zip']);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:a');
  });

  it('downloads when the browser refuses its window, not when the user closes it', async () => {
    const clicked = downloads();
    picker({ choose: failWith('SecurityError') });
    expect(await writeInBrowser(file, 'a.zip')).toMatchObject({ status: 'handed-over' });
    picker({ choose: failWith('AbortError') });
    expect(await writeInBrowser(file, 'a.zip')).toEqual({ status: 'cancelled' });
    expect(clicked).toEqual(['a.zip']);
  });

  it.each<[Error, WriteResult]>([
    [failWith('QuotaExceededError'), { status: 'not-enough-space', neededBytes: 100, freeBytes: null }],
    [failWith('NotAllowedError'), { status: 'failed', message: 'NotAllowedError' }],
  ])('removes the empty file it leaves after %s, but not an older one', async (write, expected) => {
    const empty = picker({ write });
    expect(await writeInBrowser(file, 'a.zip')).toEqual(expected);
    expect(empty.disk).toMatchObject({ removed: true, aborted: true });
    const older = picker({ write, before: 'last week' });
    expect(await writeInBrowser(file, 'a.zip')).toEqual(expected);
    expect(older.disk).toMatchObject({ content: 'last week', removed: false });
  });

  it('can be cancelled in the middle', async () => {
    const { disk } = picker();
    const controller = new AbortController();
    expect(await writeInBrowser(file, 'a.zip', { signal: controller.signal, onProgress: () => controller.abort() })).toEqual({ status: 'cancelled' });
    expect(disk).toMatchObject({ content: '', removed: true });
  });
});

describe('saving and opening on Windows', () => {
  let projectFile: { [K in keyof WindowsBridge['projectFile']]: ReturnType<typeof vi.fn> };
  let bridge: WindowsBridge;
  const big = new Blob([new Uint8Array(PART_BYTES + 5)]);
  const options = { competitionId: 'comp-1' };
  beforeEach(() => {
    projectFile = {
      startSave: vi.fn(async (): Promise<StartedSave> => ({ status: 'ready', token: 't', fileName: 'a.zip' })),
      writePart: vi.fn(async (): Promise<WrittenPart> => ({ status: 'written' })),
      finishSave: vi.fn(async () => 'a.zip'),
      abortSave: vi.fn(async () => {}),
      startOpen: vi.fn(), readPart: vi.fn(async () => new Uint8Array([7])), closeOpened: vi.fn(async () => {}),
      photoSize: vi.fn(), readPhotoPart: vi.fn(async () => new Uint8Array([9])), freeSpace: vi.fn(),
    };
    bridge = { projectFile } as unknown as WindowsBridge;
  });

  it('writes in parts and finishes', async () => {
    expect(await writeOnWindows(bridge, big, 'a.zip', options)).toEqual({ status: 'written', fileName: 'a.zip' });
    expect(projectFile.startSave).toHaveBeenCalledWith('a.zip', PART_BYTES + 5, 'comp-1');
    expect(projectFile.writePart.mock.calls.map(([, bytes]) => bytes.byteLength)).toEqual([PART_BYTES, 5]);
    expect(projectFile.abortSave).not.toHaveBeenCalled();
  });

  it('passes on that there is no room, before and in the middle', async () => {
    const full = { status: 'not-enough-space', neededBytes: 100, freeBytes: 5 };
    projectFile.startSave.mockResolvedValueOnce(full);
    expect(await writeOnWindows(bridge, big, 'a.zip', options)).toEqual(full);
    expect(projectFile.writePart).not.toHaveBeenCalled();
    projectFile.writePart.mockResolvedValueOnce({ status: 'written' }).mockResolvedValueOnce(full);
    expect(await writeOnWindows(bridge, big, 'a.zip', options)).toEqual(full);
    expect(projectFile.finishSave).not.toHaveBeenCalled();
  });

  it('throws the unfinished file away after a failure and after a cancel', async () => {
    projectFile.writePart.mockRejectedValueOnce(new Error('EIO'));
    expect(await writeOnWindows(bridge, big, 'a.zip', options)).toEqual({ status: 'failed', message: 'EIO' });
    const controller = new AbortController();
    expect(await writeOnWindows(bridge, big, 'a.zip', { ...options, signal: controller.signal, onProgress: () => controller.abort() })).toEqual({ status: 'cancelled' });
    expect(projectFile.abortSave.mock.calls).toEqual([['t'], ['t']]);
  });

  it('reads a chosen file in place and lets it go', async () => {
    projectFile.startOpen.mockResolvedValueOnce({ canceled: true });
    expect(await pickOnWindows(bridge, null)).toBeNull();
    projectFile.startOpen.mockResolvedValueOnce({ canceled: false, token: 'o', name: 'b.zip', size: 10 });
    const picked = (await pickOnWindows(bridge, 'comp-1'))!;
    expect(picked).toMatchObject({ name: 'b.zip', content: { size: 10 } });
    await picked.content.slice(4, 5).arrayBuffer();
    expect(projectFile.readPart).toHaveBeenCalledWith('o', 4, 1);
    picked.close!();
    expect(projectFile.closeOpened).toHaveBeenCalledWith('o');
  });

  it('tells a photo that is gone from one that cannot be read', async () => {
    const read = windowsPhotoReader(bridge);
    projectFile.photoSize.mockRejectedValueOnce(new Error("Error invoking remote method 'x': Error: NotFound: p"));
    await expect(read({ path: '/p' } as never, 'a')).rejects.toMatchObject({ name: 'NotFoundError' });
    projectFile.photoSize.mockRejectedValueOnce(new Error('EIO'));
    await expect(read({ path: '/p' } as never, 'a')).rejects.toThrow('EIO');
  });
});
