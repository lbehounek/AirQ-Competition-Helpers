/** Is a competition still the one the user agreed to lose? (review of 2026-12-29) */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TabApp } from '@airq/shared-storage';
import { competitionStamp, hasNews, mayDelete, type CompetitionState } from '../src/competitionState';
import { BACKENDS, type Backend } from './support/backends';
import { rally, store } from './support/competitions';

describe.each(BACKENDS)('the stamp of a competition on $name', ({ create }) => {
  const { id } = rally().entry;
  let backend: Backend;
  beforeEach(async () => { backend = create(); await store(backend.storage, rally()); });
  afterEach(() => { backend.dispose(); vi.restoreAllMocks(); });

  /** Change one of its two sessions. */
  const edit = async (app: 'editor' | 'map', change: object) => {
    const { storage } = backend;
    let dir = (await storage.init()).root;
    for (const name of ['competitions', id, ...(app === 'map' ? ['corridors'] : [])]) dir = await storage.getDirectoryHandle(dir, name, { create: false });
    await storage.writeJSON(dir, 'session.json', { ...(await storage.readJSON<object>(dir, 'session.json')), ...change });
  };
  const stamp = () => competitionStamp(backend.storage, id);

  it.each(['editor', 'map'] as const)('changes with every edit in the %s, and not by looking', async (app) => {
    const first = await stamp();
    expect(await stamp()).toBe(first);
    await edit(app, { version: 77 });
    const second = await stamp();
    expect(second).not.toBe(first);
    await edit(app, { updatedAt: '2026-12-30T00:00:00.000Z' });
    expect(await stamp()).not.toBe(second);
  });

  it('stays when the editor only adds the layout by itself', async () => {
    const first = await stamp();
    await edit('editor', { layoutMode: 'portrait' });
    expect(await stamp()).toBe(first);
  });

  it('is there for a competition that is gone, and null when it cannot be told', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    expect(await competitionStamp(backend.storage, 'comp-1-gone')).toBe('["missing","missing"]');
    const broken = new Proxy(backend.storage, {
      get: (target, key) => (key === 'readJSONResult' ? async () => ({ status: 'unreadable', reason: 'io', message: 'locked' }) : Reflect.get(target, key)),
    });
    expect(await competitionStamp(broken, id)).toBeNull();
  });
});

describe('what the user agreed to', () => {
  const state = (stamp: string | null, ...openIn: TabApp[]): CompetitionState => ({ stamp, isEmpty: false, openIn });
  it.each<[string, CompetitionState, CompetitionState, boolean, boolean]>([
    ['the same', state('1'), state('1'), false, true],
    ['edited', state('1'), state('2'), true, false],
    ['opened in a tab', state('1'), state('1', 'editor'), true, false],
    ['opened in one more tab', state('1', 'map'), state('1', 'map', 'editor'), true, false],
    ['closed in a tab', state('1', 'map'), state('1'), false, true],
    // Asking again would not help; deleting it is still out of the question.
    ['never readable', state(null), state(null), false, false],
    ['readable no more', state('1'), state(null), true, false],
  ])('%s', (_, agreed, now, news, deletable) => {
    expect(hasNews(agreed, now)).toBe(news);
    expect(mayDelete(agreed, now)).toBe(deletable);
  });
});
