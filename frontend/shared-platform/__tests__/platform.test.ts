import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { askForBackup, downloadBlob, goToStart, isWindowsApp, offersDriveBackup, openTool, takeBackupRequest } from '../src';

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

describe('asking for the backup from another page (2027-01-01)', () => {
  const kept = new Map<string, string>();
  beforeEach(() => {
    kept.clear();
    vi.stubGlobal('sessionStorage', {
      getItem: (key: string) => kept.get(key) ?? null,
      setItem: (key: string, value: string) => { kept.set(key, value); },
      removeItem: (key: string) => { kept.delete(key); },
    });
  });

  it('is taken once, by the page that comes next', async () => {
    expect(await takeBackupRequest()).toBe(false);
    await askForBackup(1000);
    expect(await takeBackupRequest(2000)).toBe(true);
    expect(await takeBackupRequest(2000)).toBe(false);
    expect(kept.size).toBe(0);
  });

  it('says nothing about the competition, and the address stays as it was', async () => {
    await askForBackup(1000);
    expect([...kept.values()]).toEqual(['1000']);
    expect(place.href).toBe('here');
  });

  it('is forgotten when the start page comes much later, or the clock went back', async () => {
    await askForBackup(1000);
    expect(await takeBackupRequest(1000 + 2 * 60_000)).toBe(false);
    expect(kept.size).toBe(0);
    await askForBackup(5000);
    expect(await takeBackupRequest(4000)).toBe(false);
  });

  it.each(['soon', '', '-5', 'NaN', '1e999'])('ignores a stored value of %j', async (value) => {
    await askForBackup(1);
    kept.set([...kept.keys()][0]!, value);
    expect(await takeBackupRequest(2)).toBe(false);
  });

  it('does nothing, and breaks nothing, where the tab cannot keep it', async () => {
    vi.stubGlobal('sessionStorage', { getItem() { throw new Error('denied'); }, setItem() { throw new Error('denied'); }, removeItem() {} });
    await expect(askForBackup()).resolves.toBeUndefined();
    expect(await takeBackupRequest()).toBe(false);
  });

  it('goes through the main process in the Windows app, whose pages share no store', async () => {
    const drive = { askForBackup: vi.fn(async () => {}), takeBackupRequest: vi.fn(async () => true) };
    setBridge({ isElectron: true, drive });
    await askForBackup();
    expect(kept.size).toBe(0);
    expect(await takeBackupRequest()).toBe(true);
    expect(drive.askForBackup).toHaveBeenCalledOnce();
    drive.takeBackupRequest.mockRejectedValue(new Error('gone'));
    drive.askForBackup.mockRejectedValue(new Error('gone'));
    await expect(askForBackup()).resolves.toBeUndefined();
    expect(await takeBackupRequest()).toBe(false);
  });

  it('is offered only by a build that was told so', () => {
    expect(offersDriveBackup()).toBe(false);
    expect(offersDriveBackup({ VITE_DRIVE_BACKUP: '1' })).toBe(true);
    for (const other of ['true', '', '0', 1, undefined]) expect(offersDriveBackup({ VITE_DRIVE_BACKUP: other })).toBe(false);
    expect(offersDriveBackup(undefined)).toBe(false);
  });
});
