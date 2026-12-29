/**
 * STO-10, 2026-12-29: the list of competitions was read, changed and written back
 * without a lock, so of two changes at the same time one was lost.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { withIndexLock } from '../src/indexLock';
import { FakeBrowser, installLocks } from './support/fakeBrowser';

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

  it('does so within one page also without Web Locks', async () => {
    expect(await twoChanges()).toEqual(['a', 'b']);
  });

  it('a change that fails does not block the next one', async () => {
    await expect(withIndexLock(async () => { throw new Error('disk'); })).rejects.toThrow('disk');
    expect(await twoChanges()).toEqual(['a', 'b']);
  });
});
