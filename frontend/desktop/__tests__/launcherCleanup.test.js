// Regression, 2026-12-23: SEC-03 / UX-05 / PAR-MC-N14. One click on the
// launcher's "Clean up" banner permanently deleted every competition CREATED
// more than 30 days ago, with no names and no confirmation, and one failed
// delete silently abandoned the rest.
//
// Runs the real renderer/index.html + renderer/app.js in jsdom. `electronAPI`
// is the only double: it keeps an in-memory index and answers the candidate
// question with the same lib code the main process uses. jsdom is not declared
// by this package; the workspace installs hoisted (frontend/.npmrc), so the
// copy the web packages declare resolves here too.

import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { JSDOM, VirtualConsole } from 'jsdom';

const RENDERER = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'renderer');
const HTML = fs.readFileSync(path.join(RENDERER, 'index.html'), 'utf8');
const APP_JS = fs.readFileSync(path.join(RENDERER, 'app.js'), 'utf8');

// Generous, so that a loaded machine is slow rather than red.
vi.setConfig({ testTimeout: 60_000 });
const waitFor = (check) => vi.waitFor(check, { timeout: 15_000 });

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days) => new Date(Date.now() - days * DAY_MS).toISOString();
const competition = (id, created, changed, photoCount = 0) => ({
  id, name: `Name ${id}`, createdAt: daysAgo(created), lastModified: daysAgo(changed), photoCount,
});

let dom;
afterEach(() => {
  dom?.window.close();
  vi.restoreAllMocks();
});

/** Start the launcher on the given competitions; returns handles for the test. */
async function openLauncher(competitions, activeCompetitionId, { deleteOne, beforeSetActive, locale = 'cs' } = {}) {
  const index = { competitions: [...competitions], activeCompetitionId, version: 1 };
  const remove = (id) => { index.competitions = index.competitions.filter((c) => c.id !== id); };
  const deleteSpy = vi.fn(async (id) => {
    await deleteOne?.(id);
    remove(id);
    return { activeCompetitionId: index.activeCompetitionId };
  });
  dom = new JSDOM(HTML, {
    url: 'https://launcher.example/',
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  });
  const { window } = dom;
  // jsdom implements <dialog> without its modal methods.
  const dialogProto = window.HTMLDialogElement.prototype;
  dialogProto.showModal ??= function showModal() { this.open = true; };
  dialogProto.close ??= function close() { this.open = false; };
  window.localStorage.setItem('airq.launcher.onboarding.v1', 'seen');
  window.electronAPI = {
    getConfig: async () => locale,
    setConfig: async () => {},
    competitions: {
      list: async () => structuredClone(index),
      setActive: async (id) => { await beforeSetActive?.(); index.activeCompetitionId = id; },
      delete: deleteSpy,
      cleanupCandidates: async () => {
        const { findCleanupCandidates } = createRequire(import.meta.url)('../lib/cleanupCandidates.js');
        return findCleanupCandidates(structuredClone(index), path.join(RENDERER, 'no-such-directory'));
      },
    },
  };
  window.eval(APP_JS);
  const $ = (id) => window.document.getElementById(id);
  const visible = (id) => !$(id).classList.contains('hidden');
  await waitFor(() => expect($('competition-select').disabled).toBe(false));
  return { window, $, visible, deleteSpy, index, ids: () => index.competitions.map((c) => c.id) };
}

describe('launcher clean-up', () => {
  it('lists name, last change and photo count, and deletes nothing before confirmation', async () => {
    const app = await openLauncher(
      [competition('open', 60, 60), competition('stale', 60, 45, 12), competition('early', 60, 2)],
      'open',
    );
    await waitFor(() => expect(app.visible('cleanup-banner')).toBe(true));
    app.$('cleanup-action').click();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(app.deleteSpy).not.toHaveBeenCalled();

    const rows = [...app.$('cleanup-list').children].map((li) => li.textContent);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toContain('Name stale');
    expect(rows[0]).toContain(new Date(daysAgo(45)).toLocaleDateString('cs'));
    expect(rows[0]).toContain('12');

    app.$('cleanup-cancel').click();
    expect(app.$('cleanup-dialog').open).toBe(false);
    expect(app.ids()).toEqual(['open', 'stale', 'early']);
  });

  it('shows no banner when only the active competition is old', async () => {
    const app = await openLauncher([competition('open', 60, 60), competition('fresh', 1, 1)], 'open');
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(app.visible('cleanup-banner')).toBe(false);
  });

  it('withdraws a competition from the clean-up once it is selected as active', async () => {
    const app = await openLauncher([competition('open', 1, 1), competition('stale', 60, 45)], 'open');
    await waitFor(() => expect(app.visible('cleanup-banner')).toBe(true));
    app.$('competition-select').value = 'stale';
    app.$('competition-select').dispatchEvent(new app.window.Event('change'));
    await waitFor(() => expect(app.visible('cleanup-banner')).toBe(false));
  });

  it('spares a competition whose activation finishes while the dialog is open', async () => {
    let activate;
    const activation = new Promise((resolve) => { activate = resolve; });
    const app = await openLauncher(
      [competition('open', 60, 60), competition('stale', 60, 45), competition('other', 60, 40)],
      'open',
      { beforeSetActive: () => activation },
    );
    await waitFor(() => expect(app.visible('cleanup-banner')).toBe(true));
    app.$('competition-select').value = 'stale';
    app.$('competition-select').dispatchEvent(new app.window.Event('change'));
    app.$('cleanup-action').click(); // lists `stale` and `other`
    activate();
    await new Promise((resolve) => setTimeout(resolve, 20));
    app.$('cleanup-confirm').click();
    await waitFor(() => expect(app.$('cleanup-spared').textContent).toContain('Name stale'));
    // `open` became a candidate meanwhile, but the user never saw it listed.
    expect(app.ids()).toEqual(['open', 'stale']);
  });

  // Review of the clean-up change, 2026-12-23: the list is as old as the open
  // dialog. A second running copy of the app can change a competition meanwhile.
  it('spares a competition changed since it was listed', async () => {
    const app = await openLauncher(
      [competition('open', 1, 1), competition('edited', 60, 50), competition('stale', 60, 45)],
      'open',
    );
    await waitFor(() => expect(app.visible('cleanup-banner')).toBe(true));
    app.$('cleanup-action').click();
    app.index.competitions.find((c) => c.id === 'edited').lastModified = daysAgo(0);
    app.$('cleanup-confirm').click();
    await waitFor(() => expect(app.ids()).toEqual(['open', 'edited']));
    await waitFor(() => expect(app.$('cleanup-spared').textContent).toContain('Name edited'));
  });

  // Review of PR #151, finding F4, 2026-12-23: a spared competition was offered
  // for a retry that is refused every time, because it compares with the same
  // old list.
  it('names a spared competition apart from a failed one and retries only the failed one', async () => {
    let locked = true;
    const app = await openLauncher(
      [competition('open', 1, 1), competition('edited', 60, 50), competition('stuck', 60, 45)],
      'open',
      { deleteOne: async (id) => { if (id === 'stuck' && locked) throw new Error('EBUSY'); } },
    );
    await waitFor(() => expect(app.visible('cleanup-banner')).toBe(true));
    app.$('cleanup-action').click();
    app.index.competitions.find((c) => c.id === 'edited').lastModified = daysAgo(0);
    app.$('cleanup-confirm').click();

    await waitFor(() => expect(app.$('cleanup-error').textContent).toContain('Name stuck'));
    expect([...app.$('cleanup-list').children].map((li) => li.textContent)).toEqual([
      expect.stringContaining('Name stuck'),
    ]);
    expect(app.$('cleanup-error').textContent).not.toContain('Name edited');
    expect(app.$('cleanup-spared').textContent).toContain('Name edited');
    expect(app.$('cleanup-spared').textContent).not.toContain('Name stuck');

    locked = false;
    app.$('cleanup-confirm').click();
    await waitFor(() => expect(app.$('cleanup-dialog').open).toBe(false));
    expect(app.ids()).toEqual(['open', 'edited']);
  });

  it('offers only "Close" when every listed competition was spared', async () => {
    const app = await openLauncher(
      [competition('open', 1, 1), competition('edited', 60, 50), competition('later', 60, 5)],
      'open',
    );
    await waitFor(() => expect(app.visible('cleanup-banner')).toBe(true));
    app.$('cleanup-action').click();
    const edited = app.index.competitions.find((c) => c.id === 'edited');
    edited.lastModified = daysAgo(0);
    // Same outcome, and the banner stays, so that the dialog can be reopened.
    app.index.competitions.find((c) => c.id === 'later').lastModified = daysAgo(40);
    app.$('cleanup-confirm').click();

    await waitFor(() => expect(app.visible('cleanup-confirm')).toBe(false));
    expect(app.$('cleanup-dialog').open).toBe(true);
    expect(app.$('cleanup-spared').textContent).toContain('Name edited');
    expect(app.$('cleanup-title').textContent).toBe('Vyčištění dokončeno');
    expect(app.visible('cleanup-warning')).toBe(false);
    expect(app.$('cleanup-cancel').textContent.trim()).toBe('Zavřít');
    app.$('cleanup-cancel').click();
    expect(app.$('cleanup-dialog').open).toBe(false);

    // The next clean-up asks from scratch, with nothing left over from this one.
    app.$('cleanup-action').click();
    expect(app.$('cleanup-title').textContent).toBe('Smazat staré soutěže?');
    expect(app.visible('cleanup-warning')).toBe(true);
    expect(app.visible('cleanup-spared')).toBe(false);
    expect(app.visible('cleanup-confirm')).toBe(true);
    expect(app.$('cleanup-cancel').textContent.trim()).toBe('Zrušit');
    expect(app.$('cleanup-list').textContent).toContain('Name later');
  });

  // Same finding: the user has what they asked for, so it is not a failure.
  it('counts a competition already deleted by a second running copy as deleted', async () => {
    const app = await openLauncher(
      [competition('open', 1, 1), competition('gone', 60, 50), competition('stale', 60, 45)],
      'open',
    );
    await waitFor(() => expect(app.visible('cleanup-banner')).toBe(true));
    app.$('cleanup-action').click();
    app.index.competitions = app.index.competitions.filter((c) => c.id !== 'gone');
    app.$('cleanup-confirm').click();
    await waitFor(() => expect(app.ids()).toEqual(['open']));
    await waitFor(() => expect(app.$('cleanup-dialog').open).toBe(false));
    expect(app.deleteSpy.mock.calls).toEqual([['stale']]);
  });

  // Review of PR #151, finding F5, 2026-12-23: such an entry is judged by its
  // creation date, but was shown as "Invalid Date".
  it('shows the creation date when the last change is unreadable', async () => {
    const damaged = { ...competition('damaged', 60, 60), lastModified: 'nonsense' };
    const app = await openLauncher([competition('open', 1, 1), damaged], 'open');
    await waitFor(() => expect(app.visible('cleanup-banner')).toBe(true));
    app.$('cleanup-action').click();
    expect(app.$('cleanup-list').textContent).toContain(new Date(daysAgo(60)).toLocaleDateString('cs'));
  });

  // Review of PR #151, finding F6, 2026-12-23. Both labels are rewritten at run
  // time (translation, count), which must not take the icon with it.
  it('keeps an icon on both dialog buttons in either language', async () => {
    const app = await openLauncher([competition('open', 1, 1), competition('stale', 60, 45)], 'open');
    await waitFor(() => expect(app.visible('cleanup-banner')).toBe(true));
    const buttons = () => ['cleanup-cancel', 'cleanup-confirm'].map((id) => [
      app.$(id).querySelectorAll('svg[aria-hidden="true"]').length, app.$(id).textContent.trim(),
    ]);
    app.$('cleanup-action').click();
    expect(buttons()).toEqual([[1, 'Zrušit'], [1, 'Trvale smazat (1)']]);
    app.$('cleanup-cancel').click();

    app.window.document.querySelector('.lang-btn[data-lang="en"]').click();
    await waitFor(() => expect(app.$('cleanup-title').textContent).toBe('Delete old competitions?'));
    app.$('cleanup-action').click();
    expect(buttons()).toEqual([[1, 'Cancel'], [1, 'Delete permanently (1)']]);
  });

  // Review of the clean-up change, 2026-12-23: the banner announced 1 old
  // competition, the dialog behind it deleted 3 and gave no reason for any.
  it('announces everything the dialog lists and says why each one is there', async () => {
    const recent = Array.from({ length: 12 }, (_, i) => competition(`r${i}`, 20, i / 2));
    const app = await openLauncher([competition('stale', 60, 60), ...recent], 'r0', { locale: 'en' });
    await waitFor(() => expect(app.visible('cleanup-banner')).toBe(true));
    expect(app.$('cleanup-text').textContent).toMatch(/\b3\b.*30 days: 1\b.*10: 2\b/);

    app.$('cleanup-action').click();
    const rows = [...app.$('cleanup-list').children].map((li) => li.textContent);
    expect(rows).toHaveLength(3);
    expect(rows[0]).toMatch(/Name stale.*60 days/);
    expect(rows[1]).toMatch(/Name r11.*limit of 10/);
    expect(rows[2]).toMatch(/Name r10.*limit of 10/);
    expect(app.$('cleanup-dialog').textContent).not.toMatch(/competition\.|\{/);
  });

  it('shows progress, survives one failure, names it and retries only that one', async () => {
    let locked = true;
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const app = await openLauncher(
      [competition('open', 60, 60), competition('stuck', 60, 50), competition('stale', 60, 45)],
      'open',
      {
        deleteOne: async (id) => {
          await gate;
          if (id === 'stuck' && locked) throw new Error('EBUSY');
        },
      },
    );
    await waitFor(() => expect(app.visible('cleanup-banner')).toBe(true));
    app.$('cleanup-action').click();
    app.$('cleanup-confirm').click();
    await waitFor(() => expect(app.$('cleanup-status').textContent).toMatch(/1.*2.*Name stuck/));
    expect(app.$('cleanup-confirm').disabled).toBe(true);
    expect(app.$('cleanup-cancel').disabled).toBe(true);
    // Escape must not hide a delete that is still running.
    const escape = new app.window.Event('cancel', { cancelable: true });
    app.$('cleanup-dialog').dispatchEvent(escape);
    expect(escape.defaultPrevented).toBe(true);
    // Chromium ignores a second prevented `cancel`, so the key press itself
    // has to be swallowed too (found by pressing Escape twice in a browser).
    const key = new app.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    app.$('cleanup-dialog').dispatchEvent(key);
    expect(key.defaultPrevented).toBe(true);
    release();

    await waitFor(() => expect(app.$('cleanup-error').textContent).toContain('Name stuck'));
    expect(app.$('cleanup-error').textContent).not.toContain('Name stale');
    expect(app.ids()).toEqual(['open', 'stuck']);
    expect(app.$('cleanup-dialog').open).toBe(true);
    expect([...app.$('cleanup-list').children]).toHaveLength(1);

    locked = false;
    app.$('cleanup-confirm').click();
    await waitFor(() => expect(app.$('cleanup-dialog').open).toBe(false));
    expect(app.ids()).toEqual(['open']);
    expect(app.visible('cleanup-banner')).toBe(false);
  });

  it('has every clean-up text in both languages', async () => {
    const readTexts = async (locale) => {
      const app = await openLauncher([competition('open', 1, 1), competition('stale', 60, 45)], 'open', { locale });
      await waitFor(() => expect(app.visible('cleanup-banner')).toBe(true));
      app.$('cleanup-action').click();
      const text = `${app.$('cleanup-banner').textContent} ${app.$('cleanup-dialog').textContent}`;
      expect(text).not.toMatch(/competition\.|\{/); // no untranslated key or unfilled placeholder
      return text;
    };
    expect(await readTexts('cs')).toContain('Poslední změna');
    expect(await readTexts('en')).toContain('Last change');
  });
});

// Review of PR #151, finding R2-1, 2026-12-23: the clean-up added a second,
// stricter `tf`. In a classic script the later declaration silently replaces the
// earlier one for the whole file, and neither the browser nor a test objects.
it('declares every top-level function of the launcher script once', () => {
  const names = [...APP_JS.matchAll(/^(?:async\s+)?function\s*\*?\s*([\w$]+)/gm)].map((match) => match[1]);
  expect(names).toContain('tf'); // the pattern still finds declarations
  expect(names.filter((name, i) => names.indexOf(name) !== i)).toEqual([]);
});
