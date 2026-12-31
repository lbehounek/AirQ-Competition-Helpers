/**
 * The language of the three apps, each through its own binding of `createI18n`. Until
 * 2026-12-30 each had a copy of the provider. The cases were written against those
 * copies first; what has changed since is dated in the test that says so.
 */
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

type T = (key: string, params?: Record<string, string | number>) => string;
interface AppLanguage {
  I18nProvider: (props: { children: ReactNode }) => ReactNode;
  useI18n: () => { locale: string; setLocale: (locale: never) => unknown; t: T };
}

/** A key both languages have, its two texts, and its title. */
const APPS = [
  {
    app: 'landing', load: () => import('../../landing/src/contexts/I18nContext'),
    key: 'competition.deleteBtn', czech: 'Smazat', english: 'Delete',
    title: { cz: 'Příprava soutěže · AirQ', en: 'Competition preparation · AirQ' },
  },
  {
    app: 'map-corridors', load: () => import('../../map-corridors/src/contexts/I18nContext'),
    key: 'popup.delete', czech: 'Smazat', english: 'Delete',
    title: null, // set by the app itself, from the name of the tool
  },
  {
    app: 'photo-helper', load: () => import('../../photo-helper/src/contexts/I18nContext'),
    key: 'common.delete', czech: 'Smazat', english: 'Delete',
    title: { cz: 'Foto editor · AirQ', en: 'Photo Editor · AirQ' },
  },
] as const;

let host: HTMLElement;
let root: Root;
let current: ReturnType<AppLanguage['useI18n']>;
/** What the page said in each render, from the first one on. */
let said: string[];

beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  vi.resetModules(); // the start page looks once, while loading, where it runs
  localStorage.clear();
  document.title = 'before';
  document.documentElement.lang = '';
  said = [];
  for (const level of ['log', 'warn', 'error'] as const) vi.spyOn(console, level).mockImplementation(() => {});
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  delete (window as { electronAPI?: unknown }).electronAPI;
});

describe.each(APPS)('$app', ({ load, key, czech, english, title }) => {
  /** Show one text of the app inside its provider. */
  async function open() {
    const { I18nProvider, useI18n } = await load() as unknown as AppLanguage;
    function Page() {
      current = useI18n();
      said.push(current.t(key));
      return <p>{current.t(key)}</p>;
    }
    const show = () => act(async () => root.render(<I18nProvider><Page /></I18nProvider>));
    await show();
    return show;
  }
  /** Install the bridge of the Windows app, with settings of its own. */
  function onWindows(settings: Record<string, string>) {
    const bridge = {
      isElectron: true,
      getConfig: vi.fn(async (name: string): Promise<string | undefined> => settings[name]),
      setConfig: vi.fn(async (name: string, value: string) => { settings[name] = value; return true; }),
      setMenuLocale: vi.fn(async () => {}),
    };
    (window as { electronAPI?: unknown }).electronAPI = bridge;
    return bridge;
  }
  const change = (locale: string) => act(async () => { await current.setLocale(locale as never); });
  const expectCzech = () => {
    expect(host.textContent).toBe(czech);
    expect(current.locale).toBe('cz');
    expect(document.documentElement.lang).toBe('cs');
    expect(document.title).toBe(title?.cz ?? 'before');
  };
  const expectEnglish = () => {
    expect(host.textContent).toBe(english);
    expect(current.locale).toBe('en');
    expect(document.documentElement.lang).toBe('en');
    expect(document.title).toBe(title?.en ?? 'before');
  };

  it.each([
    ['nothing', null], ['Czech', 'cz'], ['the code older versions stored', 'cs'], ['nonsense', 'de'], ['an empty text', ''],
  ])('is Czech when the browser has stored %s', async (_name, stored) => {
    if (stored !== null) localStorage.setItem('app-locale', stored);
    await open();
    expectCzech();
  });

  it('is the one stored in the browser', async () => {
    localStorage.setItem('app-locale', 'en');
    await open();
    expectEnglish();
    // 2026-12-30: the editor and the map drew once in Czech before they looked.
    expect(new Set(said)).toEqual(new Set([english]));
  });

  it('is Czech, and can still be changed, when the browser refuses its storage', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new DOMException('no', 'SecurityError'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new DOMException('no', 'SecurityError'); });
    await open();
    expectCzech();
    await change('en');
    expectEnglish();
  });

  it('changes at once and for the next visit; an unknown one means Czech', async () => {
    await open();
    await change('en');
    expectEnglish();
    expect(localStorage.getItem('app-locale')).toBe('en');
    await change('de');
    expectCzech();
    expect(localStorage.getItem('app-locale')).toBe('cz');
  });

  // 2026-12-30: an open page kept its language until it was loaded again.
  it('follows a change made in another tab, and nothing else that is stored there', async () => {
    await open();
    const stored = (event: StorageEventInit) => act(async () => { window.dispatchEvent(new StorageEvent('storage', event)); });
    await stored({ key: 'other', newValue: 'en' });
    expectCzech();
    await stored({ key: 'app-locale', newValue: 'en' });
    expectEnglish();
    await stored({ key: 'app-locale', newValue: null });
    await stored({ key: null, newValue: null }); // everything cleared
    expectEnglish();
    await act(async () => root.unmount());
    root = createRoot(host);
    await stored({ key: 'app-locale', newValue: 'cz' });
    expect(document.documentElement.lang).toBe('en'); // a page that is gone does not listen
  });

  it('gives components the same `t` until the language changes', async () => {
    const show = await open();
    const { t, setLocale } = current;
    await show();
    expect(said.length).toBeGreaterThan(1); // drawn again, or this would prove nothing
    expect(current.t).toBe(t);
    await change('en');
    expect(current.t).not.toBe(t);
    expect(current.setLocale).toBe(setLocale);
  });

  it('says the key when there is no such text', async () => {
    await open();
    expect(current.t('no.such.text')).toBe('no.such.text');
    expect(current.t(`${key}.deeper`)).toBe(`${key}.deeper`);
  });

  describe('in the Windows app', () => {
    it('comes from the settings, goes there, and the menu follows', async () => {
      const settings: Record<string, string> = { locale: 'en' };
      const { setMenuLocale } = onWindows(settings);
      localStorage.setItem('app-locale', 'cz');
      await open();
      expectEnglish();
      expect(setMenuLocale).toHaveBeenLastCalledWith('en');
      await change('cz');
      expectCzech();
      expect(settings.locale).toBe('cz');
      expect(setMenuLocale).toHaveBeenLastCalledWith('cz');
      expect(localStorage.getItem('app-locale')).toBe('cz');
    });

    // 2026-12-30: the editor and the map were in Czech meanwhile, and the answer took back
    // a language the user had chosen in the menu before it came.
    it('waits for the settings: no page and no menu in a language nobody chose', async () => {
      const { getConfig, setMenuLocale } = onWindows({});
      let answer!: (locale: string) => void;
      getConfig.mockReturnValue(new Promise((resolve) => { answer = resolve; }));
      await open();
      expect(host.textContent).toBe('');
      expect(setMenuLocale).not.toHaveBeenCalled();
      await act(async () => answer('en'));
      expectEnglish();
      expect(setMenuLocale.mock.calls).toEqual([['en']]);
    });

    it.each([
      ['are empty', async () => undefined],
      ['cannot be read', async () => { throw new Error('gone'); }],
      ['have the old code', async () => 'cs'],
    ])('is Czech when the settings %s', async (_name, getConfig) => {
      const bridge = onWindows({});
      bridge.getConfig.mockImplementation(getConfig);
      await open();
      expectCzech();
      expect(bridge.setMenuLocale).toHaveBeenLastCalledWith('cz');
    });

    it('does not listen to the storage of the browser', async () => {
      onWindows({ locale: 'en' });
      await open();
      await act(async () => { window.dispatchEvent(new StorageEvent('storage', { key: 'app-locale', newValue: 'cz' })); });
      expectEnglish();
    });

    it.each([
      ['answer that it was not', async () => false],
      ['fail', async () => { throw new Error('gone'); }],
    ])('changes for now although it is not stored: the settings %s', async (_name, setConfig) => {
      const bridge = onWindows({});
      bridge.setConfig.mockImplementation(setConfig);
      await open();
      await change('en');
      expectEnglish();
      expect(bridge.setMenuLocale).toHaveBeenLastCalledWith('en');
    });
  });
});

describe('texts', () => {
  it('get their values, whatever these contain', async () => {
    const { I18nProvider, useI18n } = await import('../../map-corridors/src/contexts/I18nContext') as unknown as AppLanguage;
    const Page = () => <p>{useI18n().t('photo.import.more', { count: '$& {{count}}' })}</p>;
    await act(async () => root.render(<I18nProvider><Page /></I18nProvider>));
    expect(host.textContent).toBe('a další ($& {{count}})');
  });

  it('of the start page may have their own wording for Windows', async () => {
    const key = 'competition.loadFailed';
    const show = async () => {
      const { I18nProvider, useI18n } = await import('../../landing/src/contexts/I18nContext') as unknown as AppLanguage;
      const Page = () => <p>{useI18n().t(key)}</p>;
      await act(async () => root.render(<I18nProvider><Page /></I18nProvider>));
      return host.textContent;
    };
    const { default: cs } = await import('../../landing/src/locales/cs.json');
    expect(await show()).toBe(cs.competition.loadFailed);
    vi.resetModules();
    (window as { electronAPI?: unknown }).electronAPI = { isElectron: true, getConfig: async () => 'cz', setConfig: async () => true, setMenuLocale: async () => {} };
    expect(await show()).toBe(cs.desktop.competition.loadFailed);
  });
});
