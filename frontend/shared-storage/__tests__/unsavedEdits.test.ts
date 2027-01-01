/**
 * 2027-01-01: the map deleted the only file of a photo which the editor had on a sheet and
 * could not store, because the storage was full. The editor now shows a sign meanwhile.
 */
import { describe, expect, it } from 'vitest';
import { closeCompetitionTabs } from '../src/tabLocks';
import { hasUnsavedEdits, showUnsavedEdits } from '../src/unsavedEdits';
import { FakeBrowser } from './support/fakeBrowser';

const settled = () => new Promise(done => setTimeout(done, 5));

describe('the sign about unsaved edits', () => {
  it('is seen by other pages, for its competition only, until it is hidden', async () => {
    const browser = new FakeBrowser();
    const [editor, map] = [browser.open('editor').environment(), browser.open('map').environment()];
    expect(await hasUnsavedEdits('a', map)).toBe(false);
    const hide = showUnsavedEdits('a', editor);
    expect(await hasUnsavedEdits('a', map)).toBe(true);
    expect(await hasUnsavedEdits('b', map)).toBe(false);
    hide();
    await settled();
    expect(await hasUnsavedEdits('a', map)).toBe(false);
  });

  it('goes with a page that was closed or has crashed', async () => {
    const browser = new FakeBrowser();
    const editor = browser.open('editor');
    showUnsavedEdits('a', editor.environment());
    editor.close();
    expect(await hasUnsavedEdits('a', browser.open('map').environment())).toBe(false);
  });

  it('two tabs show it beside each other, and it is there until both have hidden it', async () => {
    const browser = new FakeBrowser();
    const [frozen, next, map] = ['frozen', 'next', 'map'].map(name => browser.open(name).environment());
    const hideFirst = showUnsavedEdits('a', frozen);
    const hideSecond = showUnsavedEdits('a', next);
    hideSecond();
    await settled();
    expect(await hasUnsavedEdits('a', map)).toBe(true);
    hideFirst();
    await settled();
    expect(await hasUnsavedEdits('a', map)).toBe(false);
    expect(browser.queue).toEqual([]);
  });

  it('hidden before the browser has granted it, it does not stay', async () => {
    const browser = new FakeBrowser();
    const editor = browser.open('editor').environment();
    showUnsavedEdits('a', editor)();
    await settled();
    expect(browser.held).toEqual([]);
  });

  it('the start page can delete the competition meanwhile', async () => {
    const browser = new FakeBrowser();
    showUnsavedEdits('a', browser.open('editor').environment());
    const reopen = await closeCompetitionTabs('a', browser.open('start').environment());
    reopen();
  });

  it('without Web Locks there is none, and nothing fails; when the browser refuses, the asking page is told', async () => {
    showUnsavedEdits('a', { locks: null })();
    expect(await hasUnsavedEdits('a', { locks: null })).toBe(false);
    const refusing = { query: () => Promise.reject(new Error('refused')) } as unknown as LockManager;
    await expect(hasUnsavedEdits('a', { locks: refusing })).rejects.toThrow('refused');
  });
});
