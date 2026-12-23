// @vitest-environment node
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync, existsSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import { describe, expect, it } from 'vitest';
import { PAGE_SCRIPT, PAGE_TAG, pageTag } from '../vitePlugin';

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
    const shipped = readFileSync(path.join(await buildApp({ isDesktop: false, ownsSiteRoot: true }), 't.js'));
    expect(shipped.equals(readFileSync(PAGE_SCRIPT))).toBe(true);
  });
  it('adds nothing to a desktop build', async () => {
    const dist = await buildApp({ isDesktop: true, ownsSiteRoot: true });
    expect(page(dist)).not.toContain('t.js');
    expect(readdirSync(dist).sort()).toEqual(['assets', 'index.html']);
  });
  it('fails the build instead of shipping a page without the tag', async () => {
    await expect(buildApp({ isDesktop: false }, '')).rejects.toThrow(/no script/);
  });
});

it('the vendored script is the reviewed one, byte for byte (see vendor/README.md)', () => {
  const hash = createHash('sha256').update(readFileSync(PAGE_SCRIPT)).digest('hex');
  expect(hash).toBe('788e85ad958e9410fb81896b5ddc2bb08221d67b8ba8c245e67f7c81b73047b5');
});
