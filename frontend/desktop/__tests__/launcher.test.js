// The launcher page (renderer/index.html + app.js) with a stand-in for the
// preload bridge.
//
// STO-03 / SEC-01, 2026-12-23: when the list of competitions could not be read,
// the launcher stayed on "Loading…" with the New button live and said nothing.

import { expect, it, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM, VirtualConsole } = require('jsdom');
const renderer = path.join(import.meta.dirname, '..', 'renderer');
const html = fs.readFileSync(path.join(renderer, 'index.html'), 'utf8').replace(/<script[^>]*><\/script>/g, '');
const script = fs.readFileSync(path.join(renderer, 'app.js'), 'utf8');

const INDEX = {
  competitions: [{
    id: 'comp-1', name: 'Plzeň 2026', discipline: 'precision', photoCount: 0, isActive: true,
    createdAt: '2026-12-01T08:00:00.000Z', lastModified: new Date().toISOString(),
  }],
  activeCompetitionId: 'comp-1',
  version: 1,
};

vi.setConfig({ testTimeout: 30_000 }); // the first jsdom window is slow on a busy machine

const settle = () => new Promise((resolve) => { setTimeout(resolve, 20); });

/** Open the page over the given `competitions` calls and recovery notices. */
async function openLauncher(competitions, notices = {}) {
  const dismiss = vi.fn(async () => {});
  const alerts = [];
  const { window } = new JSDOM(html, {
    url: 'https://example.com/', // localStorage needs an origin
    runScripts: 'outside-only',
    virtualConsole: new VirtualConsole(),
  });
  window.alert = (text) => alerts.push(text);
  window.electronAPI = {
    isElectron: true,
    getConfig: async () => undefined,
    setConfig: async () => true,
    setMenuLocale: async () => {},
    competitions: { setDiscipline: async () => {}, ...competitions },
    recovery: { get: async () => notices, dismiss },
  };
  window.eval(script);
  await settle();
  const el = (id) => window.document.getElementById(id);
  return { window, el, alerts, dismiss, visible: (id) => !el(id).classList.contains('hidden') };
}

it('says that the list could not be loaded, blocks "New", and recovers on retry', async () => {
  const list = vi.fn().mockRejectedValueOnce(new Error('EBUSY')).mockResolvedValue(INDEX);
  const { window, el, visible } = await openLauncher({ list });

  expect(visible('load-error-banner')).toBe(true);
  expect(el('load-error-banner').textContent).toContain('Uložená data zůstala beze změny');
  const newButton = window.document.querySelector('.btn-new');
  expect(newButton.disabled).toBe(true);
  expect(window.document.querySelector('.competition-select').textContent).toBe('Seznam není k dispozici');

  el('load-retry').click();
  expect(el('load-retry').disabled).toBe(true);
  await settle();
  expect(visible('load-error-banner')).toBe(false);
  expect(newButton.disabled).toBe(false);
  expect(window.document.querySelector('.competition-select').textContent).toContain('Plzeň 2026');
});

it('shows what was repaired until it is dismissed', async () => {
  const { el, visible, dismiss } = await openLauncher({ list: async () => INDEX }, {
    index: { cause: 'damaged', damagedCopy: 'competitions-index.damaged-x.json', competitionCount: 3, unknownDiscipline: ['$& Brno'] },
    config: { restored: false, damagedCopy: 'config.damaged-x.json' },
  });

  expect(el('index-recovery-text').textContent).toBe(
    'Seznam soutěží byl poškozený, proto jsme ho sestavili znovu ze složek soutěží. '
    + 'Počet nalezených soutěží: 3. Poškozený soubor jsme uložili jako competitions-index.damaged-x.json. '
    + 'U těchto soutěží neznáme disciplínu a zobrazují se jako Rally. Než je otevřete, zkontrolujte ji: $& Brno',
  );
  expect(el('config-recovery-text').textContent).toContain('Mapové klíče prosím zadejte znovu');

  el('index-recovery-dismiss').click();
  expect(visible('index-recovery-banner')).toBe(false);
  expect(visible('config-recovery-banner')).toBe(true);
  expect(dismiss).toHaveBeenCalledWith('index');
});

it('shows neither banner when all is well', async () => {
  const { visible } = await openLauncher({ list: async () => INDEX });
  for (const id of ['load-error-banner', 'index-recovery-banner', 'config-recovery-banner']) {
    expect(visible(id)).toBe(false);
  }
});

it('has every text in both languages, and every key used in the page', () => {
  const blocks = [...script.matchAll(/^ {2}(cs|en): \{([\s\S]*?)^ {2}\}/gm)].map(([, locale, body]) => [
    locale, [...body.matchAll(/^\s+'?([\w.]+)'?:/gm)].map((m) => m[1]).sort(),
  ]);
  const keys = Object.fromEntries(blocks);
  expect(keys.cs.length).toBeGreaterThan(20);
  expect(keys.cs).toEqual(keys.en);
  const used = [...html.matchAll(/data-i18n(?:-title|-placeholder)?="([^"]+)"/g)].map((m) => m[1]);
  expect(used.filter((key) => !keys.cs.includes(key))).toEqual([]);
});
