// HTML of the two "paste your map key" dialogs (Mapbox, Mapy.com).
//
// They were two copies of one template inside `main.js`. Extracted so that the
// save behaviour exists once and can be run in a test: the dialog used to close
// after ANY answer, also after "could not be saved" (SEC-N05).

// HTML-attribute escape for values interpolated into `value="…"`. All five
// characters, not just the terminator, so a later change of the template cannot
// open a hole; see PR #42 review.
function escapeHtmlAttr(s) {
  return String(s)
    .replace(/&/g, '&amp;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/** A value as a JS literal that is safe inside an inline <script>. */
function scriptLiteral(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

// The Close and Save icons of Material Icons, as in the apps. Drawn inline, because
// the CSP of the page forbids images and it has no React to take them from.
const CLOSE_ICON = 'M19 6.41 17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z';
const SAVE_ICON = 'M17 3H5c-1.11 0-2 .9-2 2v14c0 1.1.89 2 2 2h14c1.1 0 2-.9 2-2V7zm-5 16c-1.66 0-3-1.34-3-3s1.34-3 3-3 3 1.34 3 3-1.34 3-3 3m3-10H5V5h10z';

/** An icon in front of a button text; hidden from screen readers, the text says it. */
function icon(shape) {
  return `<svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="currentColor"><path d="${shape}"/></svg>`;
}

/**
 * Build the dialog page.
 *
 * @param {object} options
 * @param {string} options.lang         language of the texts, for screen readers
 * @param {string} options.title
 * @param {string} options.hintHtml     trusted HTML ending with `<a id="link">…</a>`
 * @param {string} options.linkUrl      address opened by that link
 * @param {string} options.placeholder
 * @param {string} options.currentToken value to prefill (escaped here)
 * @param {string} options.configKey    setting the key is stored under
 * @param {string} options.nonce        CSP nonce permitting only this inline script
 * @param {{save: string, cancel: string}} options.buttons localised
 * @param {{saveFailed: string, bridgeMissing: string}} options.messages localised
 * @returns {string} complete HTML document
 */
function buildTokenDialogHtml(options) {
  const { lang, title, hintHtml, linkUrl, placeholder, currentToken, configKey, nonce, buttons, messages } = options;
  return `
    <!DOCTYPE html>
    <html lang="${escapeHtmlAttr(lang)}">
    <head>
      <meta charset="UTF-8">
      <meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'; connect-src 'none'; img-src 'none';">
      <style>
        * { box-sizing: border-box; }
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; padding: 24px; background: #ffffff; margin: 0; }
        h3 { margin: 0 0 8px; font-size: 18px; font-weight: 600; color: #1a1a1a; }
        .hint { font-size: 13px; color: #666; margin-bottom: 16px; line-height: 1.5; }
        .hint a { color: #1976D2; text-decoration: none; cursor: pointer; }
        .hint a:hover { text-decoration: underline; }
        input { width: 100%; padding: 10px 12px; font-size: 14px; border: 1px solid #d0d0d0; border-radius: 6px; outline: none; }
        input:focus { border-color: #1976D2; box-shadow: 0 0 0 2px rgba(25,118,210,0.15); }
        .error { font-size: 13px; color: #B71C1C; margin-top: 10px; }
        .error:empty { display: none; }
        .buttons { display: flex; justify-content: flex-end; gap: 10px; margin-top: 20px; }
        button { display: inline-flex; align-items: center; gap: 8px; padding: 9px 18px; font-size: 14px; cursor: pointer; border-radius: 6px; border: 1px solid #d0d0d0; background: #fff; color: #333; }
        button:hover { background: #f5f5f5; }
        button:disabled { opacity: 0.6; cursor: default; }
        button.primary { background: #1976D2; color: white; border: none; }
        button.primary:hover { background: #1565C0; }
      </style>
    </head>
    <body>
      <h3>${title}</h3>
      <div class="hint">${hintHtml}</div>
      <input type="text" id="token" placeholder="${escapeHtmlAttr(placeholder)}" value="${escapeHtmlAttr(currentToken)}">
      <div class="error" id="error" role="alert"></div>
      <div class="buttons">
        <button id="btn-cancel">${icon(CLOSE_ICON)}${buttons.cancel}</button>
        <button class="primary" id="btn-save">${icon(SAVE_ICON)}${buttons.save}</button>
      </div>
      <script nonce="${nonce}">
        var input = document.getElementById('token');
        var saveButton = document.getElementById('btn-save');
        var errorBox = document.getElementById('error');
        function fail(message, detail) {
          console.error('[token-dialog]', message, detail);
          errorBox.textContent = message;
          saveButton.disabled = false;
        }
        function save() {
          if (saveButton.disabled) return;
          errorBox.textContent = '';
          var api = window.electronAPI;
          if (!api || typeof api.setConfig !== 'function') {
            fail(${scriptLiteral(messages.bridgeMissing)});
            return;
          }
          saveButton.disabled = true;
          api.setConfig(${scriptLiteral(configKey)}, input.value.trim())
            .then(function (saved) {
              // set-config answers false when the file could not be written. Keep
              // the window open: the typed key exists nowhere else.
              if (saved === false) fail(${scriptLiteral(messages.saveFailed)});
              else window.close();
            })
            .catch(function (err) { fail(${scriptLiteral(messages.saveFailed)}, err); });
        }
        saveButton.addEventListener('click', save);
        document.getElementById('btn-cancel').addEventListener('click', function () { window.close(); });
        document.getElementById('link').addEventListener('click', function () {
          if (window.electronAPI && typeof window.electronAPI.openExternal === 'function') {
            window.electronAPI.openExternal(${scriptLiteral(linkUrl)});
          }
        });
        input.addEventListener('keydown', function (e) {
          if (e.key === 'Enter') save();
          if (e.key === 'Escape') window.close();
        });
        input.focus();
        input.select();
      </script>
    </body>
    </html>
  `;
}

module.exports = { buildTokenDialogHtml };
