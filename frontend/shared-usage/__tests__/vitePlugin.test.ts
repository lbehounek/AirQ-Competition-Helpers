// @vitest-environment node
import { createHash } from 'node:crypto';
import type { AddressInfo } from 'node:net';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build, createServer, preview } from 'vite';
import { describe, expect, it } from 'vitest';
import { PAGE_TAG, REPORT_ADDRESS, VENDORED_SCRIPT, pageScript, pageTag } from '../vitePlugin';

/** Build a one-page app with the plugin; returns its output directory. */
async function buildApp(options: Parameters<typeof pageTag>[0], html = '<script type="module" src="/main.js"></script>') {
  const root = mkdtempSync(path.join(tmpdir(), 'page-tag-'));
  writeFileSync(path.join(root, 'index.html'), `<!doctype html><html><head><meta charset="UTF-8" /></head><body>${html}</body></html>`);
  writeFileSync(path.join(root, 'main.js'), 'document.body.dataset.ready = "1"');
  await build({ root, base: '/some-app/', configFile: false, logLevel: 'silent', plugins: [pageTag(options)] });
  return path.join(root, 'dist');
}
const page = (dist: string) => readFileSync(path.join(dist, 'index.html'), 'utf8');

describe('pageTag', () => {
  it('puts the bare tag before the app script and leaves its address alone', async () => {
    const html = page(await buildApp({ isDesktop: false }));
    expect(html.split(PAGE_TAG)).toHaveLength(2);
    // Deferred scripts run in document order, so the sender exists for the app.
    expect(html.indexOf(PAGE_TAG)).toBeLessThan(html.indexOf('type="module"'));
    expect(html).not.toContain('<!--');
  });
  it('ships the script only with the app at the site root', async () => {
    expect(existsSync(path.join(await buildApp({ isDesktop: false }), 't.js'))).toBe(false);
    const shipped = readFileSync(path.join(await buildApp({ isDesktop: false, ownsSiteRoot: true }), 't.js'), 'utf8');
    expect(shipped).toBe(pageScript());
  });
  it('adds nothing to a desktop build', async () => {
    const dist = await buildApp({ isDesktop: true, ownsSiteRoot: true });
    expect(page(dist)).not.toContain('t.js');
    expect(readdirSync(dist).sort()).toEqual(['assets', 'index.html']);
  });
  it('fails the build instead of shipping a page without the tag', async () => {
    await expect(buildApp({ isDesktop: false }, '')).rejects.toThrow(/no script/);
  });
  // The script reports to a real host from wherever it runs.
  it('leaves the page of a dev server alone', async () => {
    const server = await createServer({
      root: path.dirname(await buildApp({ isDesktop: false })), configFile: false, logLevel: 'silent',
      plugins: [pageTag({ isDesktop: false, ownsSiteRoot: true })], server: { middlewareMode: true, ws: false }, appType: 'custom',
    });
    const html = await server.transformIndexHtml('/', '<script type="module" src="/main.js"></script>');
    await server.close();
    expect(html).toContain('/main.js');
    expect(html).not.toContain('t.js');
  });
  it('refuses the script to a local preview of the build', async () => {
    const options = { isDesktop: false, ownsSiteRoot: true };
    const root = path.dirname(await buildApp(options));
    const server = await preview({ root, configFile: false, logLevel: 'silent', plugins: [pageTag(options)], preview: { host: '127.0.0.1', port: 0 } });
    try {
      const { port } = server.httpServer.address() as AddressInfo;
      const status = async (file: string) => (await fetch(`http://127.0.0.1:${port}${file}`)).status;
      expect([await status('/index.html'), await status('/t.js'), await status('/t.js?x')]).toEqual([200, 404, 404]);
    } finally {
      await server.close();
    }
  });
});

describe('pageScript', () => {
  const vendored = readFileSync(VENDORED_SCRIPT, 'utf8');

  it('differs from the vendored script only in where it reports and in the query string it leaves out', () => {
    const back = pageScript()
      .replace(JSON.stringify(REPORT_ADDRESS), '"/c.php"')
      .replace('u:t.location.pathname,', 'u:t.location.pathname+t.location.search,');
    expect(pageScript()).not.toBe(vendored);
    expect(back).toBe(vendored);
  });
  it.each([
    ['another endpoint', vendored.replace('"/c.php"', '"/d.php"'), /0x "\/c\.php"/],
    ['the endpoint in two places', `${vendored}"/c.php"`, /2x "\/c\.php"/],
    ['another way to report the address', vendored.replace('u:t.location.pathname+t.location.search', 'u:t.location.href'), /0x u:/],
  ])('throws for a new version of the script with %s', (_what, script, message) => {
    expect(() => pageScript(script)).toThrow(message);
  });
});

it('the tag and the shipped script respect the privacy signal and leave the browser storage alone', () => {
  expect(PAGE_TAG).toContain(' data-gpc>');
  expect(pageScript()).toContain('"data-gpc"');
  // 2026-12-24: the script read sessionStorage on every page, for nothing.
  expect(pageScript()).not.toMatch(/sessionStorage|localStorage|cookie|indexedDB/);
});

it('the vendored script is the reviewed one, byte for byte (see vendor/README.md)', () => {
  const hash = createHash('sha256').update(readFileSync(VENDORED_SCRIPT)).digest('hex');
  expect(hash).toBe('1951a3be4444f2bb2040cf8b0f5c7238bf338608953366667a2269fa4ae6ca53');
});
