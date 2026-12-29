// SEC-N05, 2026-12-23: the map-key dialog closed after every answer, also after
// "could not be saved", so a failed save looked like a successful one. The page
// is run here with its own inline script and a stand-in for the preload bridge.

import { expect, it, vi } from 'vitest';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { JSDOM, VirtualConsole } = require('jsdom');
const { buildTokenDialogHtml } = require('../lib/tokenDialog');

const FAILED = 'Klíč se nepodařilo uložit </script> "x"';

/** Open the dialog; `setConfig` plays the main process. */
function openDialog(setConfig, currentToken = '') {
  const html = buildTokenDialogHtml({
    lang: 'cs', buttons: { save: 'Uložit', cancel: 'Zrušit' },
    title: 'Key', hintHtml: 'Get one at <a id="link">example.com</a>', linkUrl: 'https://example.com/key',
    placeholder: 'key', currentToken, configKey: 'mapyToken', nonce: 'abc',
    messages: { saveFailed: FAILED, bridgeMissing: 'Restartujte' },
  });
  const openExternal = vi.fn();
  const close = vi.fn();
  const { window } = new JSDOM(html, {
    runScripts: 'dangerously',
    virtualConsole: new VirtualConsole(),
    beforeParse(w) {
      if (setConfig) w.electronAPI = { setConfig, openExternal };
      w.close = close;
    },
  });
  const el = (id) => window.document.getElementById(id);
  return { el, close, openExternal };
}

vi.setConfig({ testTimeout: 30_000 }); // the first jsdom window is slow on a busy machine

const settle = () => new Promise((resolve) => { setTimeout(resolve, 0); });

it('stays open with the typed key when the save fails, and can be retried', async () => {
  const setConfig = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const { el, close } = openDialog(setConfig);
  el('token').value = ' new-key ';

  el('btn-save').click();
  expect(el('btn-save').disabled).toBe(true);
  await settle();
  expect(close).not.toHaveBeenCalled();
  expect(el('error').textContent).toBe(FAILED);
  expect(el('token').value).toBe(' new-key ');

  el('btn-save').click();
  await settle();
  expect(setConfig.mock.calls).toEqual([['mapyToken', 'new-key'], ['mapyToken', 'new-key']]);
  expect(close).toHaveBeenCalledTimes(1);
});

it('reports a call that is rejected', async () => {
  const { el, close } = openDialog(vi.fn().mockRejectedValue(new Error('untrusted sender')));
  el('btn-save').click();
  await settle();
  expect(el('error').textContent).toBe(FAILED);
  expect(close).not.toHaveBeenCalled();
});

it('reports a missing bridge', () => {
  const { el } = openDialog(null);
  el('btn-save').click();
  expect(el('error').textContent).toBe('Restartujte');
});

it('prefills a stored key without letting it break out of the attribute', () => {
  const token = '"><img src=x onerror=alert(1)>&\'';
  const { el } = openDialog(vi.fn(), token);
  expect(el('token').value).toBe(token);
});

it('opens the provider page through the bridge', () => {
  const { el, openExternal } = openDialog(vi.fn());
  el('link').click();
  expect(openExternal).toHaveBeenCalledWith('https://example.com/key');
});
