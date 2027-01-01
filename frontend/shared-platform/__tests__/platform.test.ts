import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { downloadBlob, goToStart, isWindowsApp, openTool } from '../src';

const setBridge = (bridge?: object) => { (window as { electronAPI?: unknown }).electronAPI = bridge; };
let place: { href: string };

beforeEach(() => {
  place = { href: 'here' };
  vi.stubGlobal('location', place);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  setBridge();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it('knows the Windows app by its bridge', () => {
  expect(isWindowsApp()).toBe(false);
  setBridge({ isElectron: true });
  expect(isWindowsApp()).toBe(true);
});

describe('the way to the start page', () => {
  it('is an address on the web', async () => {
    expect(await goToStart()).toBe(true);
    expect(place.href).toBe('/');
  });

  it('is a call in the Windows app; a failed one leaves the page as it is and says so', async () => {
    const goHome = vi.fn(async () => {});
    setBridge({ goHome });
    expect(await goToStart()).toBe(true);
    expect(goHome).toHaveBeenCalledTimes(1);
    goHome.mockRejectedValue(new Error('gone'));
    expect(await goToStart()).toBe(false);
    expect(console.error).toHaveBeenCalledTimes(1);
    expect(place.href).toBe('here');
  });
});

describe('the way to a tool', () => {
  it.each([
    ['both', { competitionId: 'c-1', discipline: 'precision' }, '/photo-helper/?competitionId=c-1&discipline=precision'],
    ['no discipline', { competitionId: 'c-1', discipline: null }, '/photo-helper/?competitionId=c-1'],
    ['nothing', { competitionId: null, discipline: null }, '/photo-helper/?'],
    ['an id that would split the address', { competitionId: 'a&discipline=rally#?', discipline: 'precision' },
      '/photo-helper/?competitionId=a%26discipline%3Drally%23%3F&discipline=precision'],
  ])('is an address with the competition and its discipline on the web: %s', async (_name, open, address) => {
    await openTool('photo-helper', open);
    expect(place.href).toBe(address);
  });

  it('is a call in the Windows app, which knows the discipline; the caller hears of a failure', async () => {
    const navigateToApp = vi.fn(async () => {});
    setBridge({ navigateToApp });
    await openTool('map-corridors', { competitionId: 'c-1', discipline: 'rally' });
    expect(navigateToApp.mock.calls).toEqual([['map-corridors', 'c-1']]);
    navigateToApp.mockRejectedValue(new Error('gone'));
    await expect(openTool('map-corridors', { competitionId: null, discipline: null })).rejects.toThrow('gone');
    expect(place.href).toBe('here');
  });
});

it('a download is clicked inside the page and keeps its address for a while', () => {
  vi.useFakeTimers();
  const createObjectURL = vi.fn(() => 'blob:1');
  const revokeObjectURL = vi.fn();
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL, revokeObjectURL }));
  let clicked: { name: string; href: string; inPage: boolean } | undefined;
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function click(this: HTMLAnchorElement) {
    clicked = { name: this.download, href: this.href, inPage: this.isConnected };
  });
  const blob = new Blob(['x']);
  downloadBlob(blob, 'map.png');
  expect(createObjectURL).toHaveBeenCalledWith(blob);
  expect(clicked).toEqual({ name: 'map.png', href: 'blob:1', inPage: true });
  expect(document.querySelector('a')).toBeNull();
  vi.advanceTimersByTime(999);
  expect(revokeObjectURL).not.toHaveBeenCalled();
  vi.advanceTimersByTime(1);
  expect(revokeObjectURL.mock.calls).toEqual([['blob:1']]);
});

it('a download is not a click on the page, which would close its messages (2026-12-30)', () => {
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:1', revokeObjectURL: () => {} }));
  const elsewhere = vi.fn((event: Event) => event.preventDefault());
  const clicked = vi.fn((event: Event) => event.preventDefault()); // jsdom cannot follow the link
  document.addEventListener('click', elsewhere);
  document.addEventListener('click', clicked, { capture: true });
  downloadBlob(new Blob(['x']), 'map.png');
  document.removeEventListener('click', elsewhere);
  document.removeEventListener('click', clicked, { capture: true });
  expect(clicked).toHaveBeenCalledTimes(1);
  expect(elsewhere).not.toHaveBeenCalled();
});
