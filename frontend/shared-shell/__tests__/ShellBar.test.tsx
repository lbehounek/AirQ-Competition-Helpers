/** The bar all three apps share (one application instead of three, 2026-12-28). */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ShellBar, TourOffer, type ShellBarProps } from '../src/index';

let host: HTMLElement;
let root: Root;
beforeAll(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
});
beforeEach(() => {
  host = document.body.appendChild(document.createElement('div'));
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
});

const onNavigate = vi.fn();
const onLocaleChange = vi.fn();
const show = async (props: Partial<ShellBarProps> = {}) => {
  onNavigate.mockClear();
  onLocaleChange.mockClear();
  await act(async () => root.render(
    <ShellBar
      current="home"
      competition={{ name: 'Jarní rally', discipline: 'rally' }}
      onNavigate={onNavigate}
      locale="cz"
      onLocaleChange={onLocaleChange}
      {...props}
    />,
  ));
};
const step = (id: string) => host.querySelector<HTMLButtonElement>(`[data-step="${id}"]`)!;
const click = (el: HTMLElement) => act(async () => el.click());

describe('ShellBar', () => {
  // 2027-01-02: it was opened as a rally without a word.
  it('locks the tools for a competition of a newer version and says why', async () => {
    await show({ competition: { name: 'Pohár', discipline: null } });
    for (const id of ['map', 'editor']) {
      expect(step(id).getAttribute('aria-disabled')).toBe('true');
      expect(step(id).title).toBe('Soutěž je z novější verze aplikace');
      await click(step(id));
    }
    expect(onNavigate).not.toHaveBeenCalled();
    // The name twice, once for a phone; and no word of a discipline beside it.
    expect(step('home').textContent).toBe('PohárPohár');
  });

  it('shows the competition and both steps, in the order of the work', async () => {
    await show();
    expect([...host.querySelectorAll('[data-step]')].map((b) => b.getAttribute('aria-label')))
      .toEqual(['Jarní rally', 'Trať a fotky', 'Foto editor']);
    expect(step('home').textContent).toContain('Rally');
  });

  it('marks where the user is and goes only elsewhere', async () => {
    await show({ current: 'map' });
    expect(step('map').getAttribute('aria-current')).toBe('page');
    expect(step('editor').hasAttribute('aria-current')).toBe(false);
    await click(step('map'));
    expect(onNavigate).not.toHaveBeenCalled();
    await click(step('editor'));
    await click(step('home'));
    expect(onNavigate.mock.calls).toEqual([['editor'], ['home']]);
  });

  it('locks both steps, but not the start page, while there is no competition', async () => {
    await show({ competition: null, current: 'map' });
    expect(step('home').getAttribute('aria-label')).toBe('Nová soutěž');
    expect(['home', 'map', 'editor'].map((id) => step(id).getAttribute('aria-disabled'))).toEqual([null, 'true', 'true']);
    // The reason must reach the mouse and the keyboard; a `disabled` button takes neither.
    expect(step('editor').title).toBe('Nejdřív založte soutěž');
    expect(step('editor').disabled).toBe(false);
    await click(step('editor'));
    expect(onNavigate).not.toHaveBeenCalled();
  });

  it('does not claim there is no competition while the list is not known', async () => {
    await show({ competition: null, competitionUnknown: true });
    expect(step('home').getAttribute('aria-label')).toBe('Soutěž');
    expect(step('map').title).not.toContain('založte');
    expect(step('map').getAttribute('aria-disabled')).toBe('true');
  });

  it('takes no second click while the app is saving before it leaves', async () => {
    await show({ current: 'map', leavingTo: 'editor' });
    expect(step('editor').querySelector('[role="progressbar"]')).not.toBeNull();
    expect(step('home').disabled).toBe(true);
  });

  it.each([['saving', 'Ukládám…'], ['saved', 'Uloženo'], ['failed', 'Neuloženo']] as const)(
    'says in words that the work is %s', async (saveStatus, text) => {
      await show({ saveStatus });
      expect(host.querySelector('[data-testid="save-status"]')!.textContent).toBe(text);
    });

  it('says nothing about saving before there was anything to save', async () => {
    await show();
    expect(host.querySelector('[data-testid="save-status"]')).toBeNull();
  });

  it('switches to the other language', async () => {
    await show();
    await click(host.querySelector('[data-testid="language"]')!);
    expect(onLocaleChange).toHaveBeenCalledWith('en');
    await show({ locale: 'en' });
    expect(step('map').getAttribute('aria-label')).toBe('Course and photos');
    await click(host.querySelector('[data-testid="language"]')!);
    expect(onLocaleChange).toHaveBeenCalledWith('cz');
  });

  it('has a help button only where there is a tour', async () => {
    await show();
    expect(host.querySelector('[data-tour="help"]')).toBeNull();
    const onHelp = vi.fn();
    await show({ onHelp });
    await click(host.querySelector('[data-tour="help"]')!);
    expect(onHelp).toHaveBeenCalledTimes(1);
  });

  it('has a menu for saving to a file only where the page can do it', async () => {
    await show({ current: 'map' });
    expect(host.querySelector('[data-testid="competition-menu"]')).toBeNull();

    const onSaveToFile = vi.fn();
    await show({ current: 'map', onSaveToFile });
    const menu = () => host.querySelector<HTMLButtonElement>('[data-testid="competition-menu"]')!;
    expect(menu().getAttribute('aria-label')).toBe('Nabídka soutěže');
    await click(menu());
    const item = document.querySelector<HTMLElement>('[role="menuitem"]')!;
    expect(item.textContent).toBe('Uložit soutěž do souboru');
    expect(item.querySelector('svg')).not.toBeNull();
    await click(item);
    expect(onSaveToFile).toHaveBeenCalledOnce();

    // Leaving ends the page, and a file started now with it.
    await show({ current: 'map', onSaveToFile, leavingTo: 'editor' });
    expect(menu().disabled).toBe(true);
  });
});

describe('TourOffer', () => {
  it('starts the tour only when asked to, and can be refused', async () => {
    const onStart = vi.fn();
    const onClose = vi.fn();
    await act(async () => root.render(<TourOffer open={false} locale="cz" onStart={onStart} onClose={onClose} />));
    expect(host.textContent).toBe('');
    await act(async () => root.render(<TourOffer open locale="cz" onStart={onStart} onClose={onClose} />));
    expect(onStart).not.toHaveBeenCalled();
    const [close, start] = host.querySelectorAll('button');
    await click(start);
    await click(close);
    expect([onStart.mock.calls.length, onClose.mock.calls.length]).toEqual([1, 1]);
  });
});

// 2027-01-02: two competitions of ultralights of one day differ only in the class.
describe('the discipline in the top bar', () => {
  it('has the class of a competition of ultralights beside it, and nothing more for the others', async () => {
    const { withUlClass } = await import('@airq/shared-discipline');
    expect(withUlClass('UL', 'ul', 'B')).toBe('UL · B, C');
    expect(withUlClass('UL', 'ul', 'A')).toBe('UL · A');
    // Stored before the class was: the default one.
    expect(withUlClass('UL', 'ul', undefined)).toBe('UL · B, C');
    expect(withUlClass('Rally', 'rally', 'A')).toBe('Rally');
    expect(withUlClass('Přesné létání', 'precision', undefined)).toBe('Přesné létání');
  });
});
