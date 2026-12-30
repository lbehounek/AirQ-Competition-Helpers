import { reportExport } from '../usageReports'

/**
 * Print the content of the answer sheet from a hidden frame. `fallbackError` is shown
 * when printing fails with something that is not an error.
 *
 * `window.open()` + `w.print()` was racy in Electron — the new BrowserWindow
 * was often closed before the print dialog fired (feedback 2026-04-23).
 * A hidden iframe with `srcdoc` stays attached to the same webContents,
 * fires `onload` reliably, and prints the iframe's document directly.
 */
export function printAnswerSheet({ html, title, fallbackError }: { html: string; title: string; fallbackError: string }) {
  const styles = `@page { size: A4 portrait; margin: 12mm; } body { font-family: Arial, sans-serif; color: #111; margin: 0; } table { border-collapse: collapse; width: 100%; } th, td { border: 1px solid #999; padding: 6px 8px; font-size: 12px; text-align: left; vertical-align: middle; } th { background: #f2f2f2; } svg { display: inline-block; vertical-align: middle; }`
  const docHtml = `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title><style>${styles}</style></head><body>${html}</body></html>`
  const iframe = document.createElement('iframe')
  iframe.setAttribute('aria-hidden', 'true')
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden;'
  iframe.srcdoc = docHtml
  const cleanup = () => {
    try { iframe.remove() } catch {}
  }
  iframe.onload = () => {
    const win = iframe.contentWindow
    if (!win) { cleanup(); return }
    // Print dialog is modal; run it on a microtask so onload resolves first.
    setTimeout(() => {
      try {
        win.focus()
        win.print()
        reportExport('answer_sheet', 'ok')
      } catch (err) {
        // Match `handlePrintMap` — user should see why print failed, not
        // just a silent no-op. Common triggers: no printer configured,
        // iframe contentWindow detached, kiosk-restricted environment.
        console.error('Answer-sheet print failed:', err)
        reportExport('answer_sheet', 'failed')
        alert(err instanceof Error ? err.message : fallbackError)
      }
      // Give Electron a moment to present / dismiss the print dialog before
      // the iframe gets torn down.
      setTimeout(cleanup, 800)
    }, 0)
  }
  document.body.appendChild(iframe)
}
