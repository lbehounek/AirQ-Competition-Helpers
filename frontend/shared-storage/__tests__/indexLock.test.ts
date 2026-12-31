/**
 * STO-10, 2026-12-29: the list of competitions was read, changed and written back
 * without a lock, so of two changes at the same time one was lost.
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { missingStorageApi } from '../src/browserSupport';
import { withIndexLock } from '../src/indexLock';
import { isLockBusy } from '../src/lockRequest';
import { FakeBrowser, installLocks } from './support/fakeBrowser';
import { MemoryDirectory, installOpfs } from './support/inMemoryOpfs';

/** Two overlapping read-change-writes of one value; what is left at the end. */
async function twoChanges(): Promise<string[]> {
  let list: string[] = [];
  const add = (item: string) => withIndexLock(async () => {
    const read = [...list];
    await new Promise((done) => setTimeout(done, 5));
    list = [...read, item];
  });
  await Promise.all([add('a'), add('b')]);
  return list;
}

let undo = () => {};
afterEach(() => undo());

describe('withIndexLock (STO-10, 2026-12-29)', () => {
  it('keeps both of two changes made at once', async () => {
    const browser = new FakeBrowser();
    undo = installLocks(browser.open('A'));
    expect(await twoChanges()).toEqual(['a', 'b']);
    expect(browser.log).toEqual(['A:airq-competitions-index', 'A:airq-competitions-index']);
  });

  // Safari 15.4 to 15.6 (2026-12-29): every change of the list failed there.
  it('also in a browser with Web Locks but without AbortSignal.timeout', async () => {
    undo = installLocks(new FakeBrowser().open('A'));
    const timeout = vi.spyOn(AbortSignal, 'timeout').mockImplementation(() => { throw new TypeError('not a function'); });
    expect(await twoChanges()).toEqual(['a', 'b']);
    timeout.mockRestore();
  });

  it('does so within one page also without Web Locks', async () => {
    expect(await twoChanges()).toEqual(['a', 'b']);
  });

  it('a change that fails does not block the next one', async () => {
    await expect(withIndexLock(async () => { throw new Error('disk'); })).rejects.toThrow('disk');
    expect(await twoChanges()).toEqual(['a', 'b']);
  });

  // 2026-12-31: the page could not tell "another tab is in the way" from any other failure.
  it('says that another tab is in the way, and only then', async () => {
    const browser = new FakeBrowser();
    undo = installLocks(browser.open('A'));
    const own = await withIndexLock(async () => { throw new DOMException('of a file', 'TimeoutError'); }).catch((e: unknown) => e);
    expect(isLockBusy(own)).toBe(false);
    // Nor when it fails only after the time for waiting is over: it had the lock.
    const late = await withIndexLock(async () => {
      await new Promise((done) => setTimeout(done, 40));
      throw new Error('disk');
    }, 10).catch((e: unknown) => e);
    expect(late).toMatchObject({ message: 'disk' });
    expect(isLockBusy(late)).toBe(false);
    void browser.open('hung').locks.request('airq-competitions-index', () => new Promise(() => {}));
    const run = vi.fn(async () => {});
    expect(isLockBusy(await withIndexLock(run, 10).catch((e: unknown) => e))).toBe(true);
    expect(run).not.toHaveBeenCalled();
  });
});

// Safari 15.2 to 18 opens the storage and cannot write a file into it.
describe('missingStorageApi (2026-12-31)', () => {
  it.each([[true, null], [false, 'createWritable']] as const)('with createWritable: %s', (canWrite, missing) => {
    undo = installOpfs(async () => new MemoryDirectory(), { canWrite });
    expect(missingStorageApi()).toBe(missing);
  });
  it('without any storage', () => {
    expect(missingStorageApi()).toBe('getDirectory');
  });
});
