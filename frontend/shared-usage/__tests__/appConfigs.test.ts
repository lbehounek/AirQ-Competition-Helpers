// @vitest-environment node
// The real build configuration of every app, in both variants. The plugin being
// right is worth nothing when an app does not use it, or when the Windows build
// does.
import path from 'node:path';
import { loadConfigFromFile, type Plugin } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';

/** Names of the plugins in an app's `vite.config.ts` for a web or desktop build. */
async function pluginNames(app: string, desktop: boolean): Promise<string[]> {
  vi.stubEnv('VITE_DESKTOP_BUILD', desktop ? 'true' : 'false');
  const root = path.resolve(__dirname, '../..', app);
  const loaded = await loadConfigFromFile({ command: 'build', mode: 'production' }, path.join(root, 'vite.config.ts'), root);
  const plugins = (loaded!.config.plugins ?? []).flat() as (Plugin | null | false)[];
  return plugins.flatMap((p) => (p ? [p.name] : []));
}

afterEach(() => { vi.unstubAllEnvs(); });

describe.each(['landing', 'photo-helper', 'map-corridors'])('%s', (app) => {
  it('tags its page in the web build and not in the desktop build', async () => {
    expect((await pluginNames(app, false)).filter((n) => n === 'airq:page-tag')).toHaveLength(1);
    expect(await pluginNames(app, true)).not.toContain('airq:page-tag');
  });
});
