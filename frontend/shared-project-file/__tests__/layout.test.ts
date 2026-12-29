/**
 * The layout of the paper sheets. The editor keeps it in the settings of the browser and
 * not in the session until somebody clicks the switch, so it was missing from the file
 * and a colleague printed 3x3 instead of 2x5 (review of 2026-12-29).
 */
import fs from 'node:fs';
import type { SafeReadStorage } from '@airq/shared-storage';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { saveProject, type LayoutMode } from '../src/index';
import { LAYOUT_SETTING } from '../src/layout';
import { BACKENDS, type Backend } from './support/backends';
import { precision, rally, store } from './support/competitions';
import { as, check, SAVED_AT } from './support/results';

const [browser, windows] = BACKENDS;

/** Settings of a browser in which the user once chose `layout`. */
const settings = (layout: string | null) =>
  vi.stubGlobal('localStorage', { getItem: (key: string) => (key === LAYOUT_SETTING ? layout : null) });

describe('layout of the sheets', () => {
  let backend: Backend;
  beforeEach(() => { backend = browser.create(); });
  afterEach(() => { backend.dispose(); vi.unstubAllGlobals(); });

  /** Save, and what the file says; `precision` has no layout in its session, `rally` has portrait. */
  async function layoutInFile(storage: SafeReadStorage, competition = precision(), layoutMode?: LayoutMode) {
    await store(storage, competition);
    const saved = as(await saveProject(storage, competition.entry.id, { savedBy: { platform: 'web' }, now: SAVED_AT, layoutMode }), 'saved');
    return { layout: (await check(saved.file)).content.editor?.layoutMode, unknown: saved.layoutUnknown };
  }

  it('comes from the settings of the browser when the session has none', async () => {
    settings('portrait');
    expect(await layoutInFile(backend.storage)).toEqual({ layout: 'portrait', unknown: false });
  });

  it.each([null, 'diagonal'])('is the one the editor starts with when the settings say %j', async (stored) => {
    settings(stored);
    expect(await layoutInFile(backend.storage)).toEqual({ layout: 'landscape', unknown: false });
  });

  it('is the one the editor starts with when the settings cannot be read', async () => {
    vi.stubGlobal('localStorage', { getItem: () => { throw new DOMException('no', 'SecurityError'); } });
    expect(await layoutInFile(backend.storage)).toEqual({ layout: 'landscape', unknown: false });
  });

  it('what the page passes goes before the settings, the session before both', async () => {
    settings('landscape');
    expect(await layoutInFile(backend.storage, precision(), 'portrait')).toEqual({ layout: 'portrait', unknown: false });
    expect(await layoutInFile(backend.storage, rally(), 'landscape')).toEqual({ layout: 'portrait', unknown: false });
  });

  it('on Windows only the editor knows it, so without its help it is reported as unknown', async () => {
    backend.dispose();
    backend = windows.create();
    settings('portrait'); // the settings of this page, not those of the editor
    expect(await layoutInFile(backend.storage)).toEqual({ layout: undefined, unknown: true });
    expect(await layoutInFile(backend.storage, precision(), 'portrait')).toEqual({ layout: 'portrait', unknown: false });
    expect(await layoutInFile(backend.storage, rally())).toEqual({ layout: 'portrait', unknown: false });
  });

  it('nothing is unknown about a competition without an editor', async () => {
    backend.dispose();
    backend = windows.create();
    const { editor: _editor, ...onlyMap } = rally();
    expect(await layoutInFile(backend.storage, onlyMap)).toEqual({ layout: undefined, unknown: false });
  });

  it('the editor still keeps it where this package looks', () => {
    const source = fs.readFileSync(new URL('../../photo-helper/src/contexts/LayoutModeContext.tsx', import.meta.url), 'utf8');
    expect(source).toContain(`localStorage.getItem('${LAYOUT_SETTING}')`);
    expect(source).toMatch(/return 'landscape';\n\s*\}\);/);
  });
});
