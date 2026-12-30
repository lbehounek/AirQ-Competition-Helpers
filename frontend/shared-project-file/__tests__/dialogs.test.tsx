// @vitest-environment jsdom
/**
 * What the dialogs do with the results of the API: above all that nothing is deleted too
 * early and no file is made that silently misses something. Reading and writing itself is
 * replaced here; the real one runs in Chromium and Electron (`landing/e2e-web`, `desktop/e2e`).
 */
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CompetitionMetadata } from '@airq/competitions';
import { competitionTab, type SafeReadStorage } from '@airq/shared-storage';
import { checkProjectFile, type CheckedProject, type CheckProjectResult } from '../src/checkProject';
import { openProject, type OpenProjectOptions, type OpenProjectResult } from '../src/openProject';
import { writeInBrowser, type PickedFile, type WriteResult } from '../src/outside';
import { saveProject, type SaveProjectOptions, type SaveProjectResult } from '../src/saveProject';
import type { CompetitionState } from '../src/competitionState';
import { OpenProjectDialog, SaveProjectDialog, StartNewDialog, type ReplacedCompetition } from '../src/screens/index';

vi.mock('../src/saveProject', () => ({ saveProject: vi.fn() }));
vi.mock('../src/checkProject', () => ({ checkProjectFile: vi.fn() }));
vi.mock('../src/openProject', () => ({ openProject: vi.fn() }));
vi.mock('../src/outside', () => ({ choosesPlace: () => true, writeInBrowser: vi.fn(), writeOnWindows: vi.fn() }));
vi.mock('@airq/shared-storage', async (original) => ({ ...(await original<object>()), appsWithOpenCompetition: vi.fn(async () => []) }));

const storage = {} as SafeReadStorage;
const saved: Extract<SaveProjectResult, { status: 'saved' }> = {
  status: 'saved', file: new Blob(['zip']), fileName: 'Plzeň.zip', photoCount: 3,
  photoProblems: [], editsLost: [], valuesLost: [], leftBehind: [], layoutUnknown: false, originalRouteLost: false,
};
const project = { name: 'Ze souboru', discipline: 'rally', savedAt: '2026-12-29T12:00:00.000Z', photoCount: 3, photoProblems: [], leftBehind: [] } as unknown as CheckedProject;
const competition = { id: 'comp-new', name: 'Ze souboru' } as CompetitionMetadata;
const WORKED_IN: CompetitionState = { stamp: '1', isEmpty: false, openIn: [] };
/** What the replaced competition is like now; a test changes it as another tab would. */
let now: CompetitionState;
const OLD: ReplacedCompetition = {
  id: 'comp-old',
  name: 'Plzeň',
  readState: async () => now,
  remove: async () => { calls.push('deleted comp-old'); return 'deleted'; },
};

let root: Root;
/** What happened outside the dialog, in order. */
let calls: string[];
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  calls = [];
  now = WORKED_IN;
  root = createRoot(document.body.appendChild(document.createElement('div')));
  vi.mocked(saveProject).mockResolvedValue(saved);
  vi.mocked(writeInBrowser).mockResolvedValue({ status: 'written', fileName: 'Plzeň.zip' });
  vi.mocked(checkProjectFile).mockResolvedValue({ status: 'ok', project });
  vi.mocked(openProject).mockImplementation(async () => { calls.push('opened'); return { status: 'opened', competition, photoProblems: [] }; });
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const text = () => document.querySelector('[role="dialog"]')?.textContent ?? '';
const button = (action: string) => document.querySelector<HTMLButtonElement>(`[data-action="${action}"]`);
const press = (action: string) => act(async () => button(action)!.click());
const settle = () => act(async () => { await new Promise((done) => setTimeout(done)); });
/** A promise that ends when the test says so. */
function later<T>() {
  let end!: (value: T) => void;
  return { promise: new Promise<T>((resolve) => { end = resolve; }), end: (value: T) => act(async () => end(value)) };
}

const showSave = async (props: Partial<Parameters<typeof SaveProjectDialog>[0]> = {}) => {
  await act(async () => root.render(
    <SaveProjectDialog locale="cz" storage={storage} competitionId="comp-old" onClose={() => calls.push('closed')} {...props} />,
  ));
  await settle();
};
const file: PickedFile = { name: 'a.zip', content: new Blob([]), close: () => { calls.push('file closed'); } };
const showOpen = async (props: Partial<Parameters<typeof OpenProjectDialog>[0]> = {}) => {
  await act(async () => root.render(
    <OpenProjectDialog
      locale="cz" storage={storage} file={file} replaces={null}
      onOpened={({ oldStayed }) => calls.push(oldStayed ? `shown, old stayed: ${oldStayed}` : 'shown')}
      onClose={() => calls.push('closed')}
      {...props}
    />,
  ));
  await settle();
};

describe('saving', () => {
  it('waits for the last changes first and shows it', async () => {
    const pending = later<boolean>();
    await showSave({ savePending: () => pending.promise });
    expect(text()).toContain('Dokončuji ukládání posledních změn…');
    expect(button('write')!.disabled).toBe(true);
    expect(saveProject).not.toHaveBeenCalled();
    await pending.end(true);
    await settle();
    expect(saveProject).toHaveBeenCalledOnce();
    expect(text()).toContain('Soubor je připravený. Fotek: 3');
  });

  it.each([['could not be saved', async () => false], ['failed', async () => { throw new Error('disk'); }]])(
    'makes no file when the last changes %s, and can try again', async (_, savePending) => {
      const pending = vi.fn(savePending);
      await showSave({ savePending: pending });
      expect(text()).toContain('Poslední změny se nepodařilo uložit');
      expect(saveProject).not.toHaveBeenCalled();
      expect(button('write')).toBeNull();
      pending.mockResolvedValue(true);
      await press('retry');
      await settle();
      expect(text()).toContain('Soubor je připravený');
    });

  it('passes the layout of the editor on and shows the progress by photos', async () => {
    const result = later<SaveProjectResult>();
    let options!: SaveProjectOptions;
    vi.mocked(saveProject).mockImplementation((_storage, _id, given) => { options = given!; return result.promise; });
    await showSave({ layoutMode: 'portrait' });
    expect(options.layoutMode).toBe('portrait');
    await act(async () => options.onProgress!({ phase: 'reading', done: 2, total: 5 }));
    expect(text()).toContain('fotka 2 z 5');
    await press('cancel');
    expect(options.signal!.aborted).toBe(true);
    expect(calls).toEqual(['closed']);
  });

  it('warns before it writes, and never without the sentence about the solution', async () => {
    vi.mocked(saveProject).mockResolvedValue({ ...saved, photoProblems: [{ photoId: '1', filename: 'IMG_1.jpg', reason: 'missing' }] });
    await showSave();
    expect(text()).toContain('IMG_1.jpg – soubor fotky chybí');
    expect(text()).toContain('Nedávejte ho posádkám');
    expect(button('write')!.textContent).toBe('Uložit i tak');
    expect(writeInBrowser).not.toHaveBeenCalled();
    await press('write');
    await settle();
    expect(text()).toContain('Soutěž je uložená v souboru „Plzeň.zip“');
    expect(text()).toContain('Nedávejte ho posádkám');
  });

  it.each<[Extract<WriteResult, { fileName: string }>['status'], boolean]>([
    ['written', false],
    ['handed-over', true],
  ])('goes on only after a click, and says what is known of the file: %s', async (status, mustWait) => {
    vi.mocked(writeInBrowser).mockResolvedValue({ status, fileName: 'a.zip' });
    await showSave({ onContinue: (written) => calls.push(`continued ${written}`) });
    await press('write');
    await settle();
    expect(calls).toEqual([]);
    expect(text().includes('Počkejte prosím, až ho ukáže jako dokončené')).toBe(mustWait);
    await press('continue');
    expect(calls).toEqual([`continued ${status}`]);
  });

  it('returns to the finished preparation when the window for saving is closed', async () => {
    const written = later<WriteResult>();
    vi.mocked(writeInBrowser).mockReturnValue(written.promise);
    await showSave({ onContinue: () => calls.push('continued') });
    await press('write');
    await settle();
    expect(text()).toContain('Čekám, než vyberete místo…');
    expect(button('write')!.disabled).toBe(true);
    await written.end({ status: 'cancelled' });
    await settle();
    expect(button('write')!.disabled).toBe(false);
    expect(button('continue')).toBeNull();
    expect(calls).toEqual([]);
  });

  // 2026-12-30: another tab took the competition over meanwhile and the file stayed old.
  it.each<[WriteResult, boolean]>([
    [{ status: 'written', fileName: 'a.zip' }, true],
    [{ status: 'cancelled' }, true],
    [{ status: 'failed', message: 'disk' }, false],
    [{ status: 'not-enough-space', neededBytes: 9, freeBytes: 1 }, false],
  ])('holds the competition in this tab until the writing has ended: %o', async (result, isWhole) => {
    const held = vi.spyOn(competitionTab, 'waitForFile');
    const written = later<WriteResult>();
    vi.mocked(writeInBrowser).mockReturnValue(written.promise);
    await showSave();
    expect(held).not.toHaveBeenCalled(); // The preparation leaves no file behind.
    await press('write');
    expect(held).toHaveBeenCalledOnce();
    await written.end(result);
    await expect(held.mock.calls[0][0]).resolves.toBe(isWhole);
    held.mockRestore();
  });

  it('says why the file is not there and does not go on', async () => {
    vi.mocked(writeInBrowser).mockResolvedValue({ status: 'not-enough-space', neededBytes: 9e8, freeBytes: null });
    await showSave({ onContinue: () => calls.push('continued') });
    await press('write');
    await settle();
    expect(text()).toContain('Na zvoleném disku není dost místa');
    expect(button('continue')).toBeNull();
    expect(button('retry')).not.toBeNull();
  });
});

describe('opening', () => {
  it('asks nothing when there is nothing to decide', async () => {
    await showOpen();
    expect(calls).toEqual(['opened', 'file closed', 'shown']);
  });

  it('deletes the old competition only after the new one is open', async () => {
    const result = later<OpenProjectResult>();
    let options!: OpenProjectOptions;
    vi.mocked(openProject).mockImplementation((_storage, _project, given) => { options = given!; return result.promise; });
    await showOpen({ replaces: OLD });
    expect(text()).toContain('soutěž „Plzeň“ se i s fotkami smaže');
    expect(openProject).not.toHaveBeenCalled();
    await press('open');
    expect(options.replaces).toBe('comp-old'); // its name is free for the new one
    await act(async () => options.onProgress!({ phase: 'writing', done: 1, total: 3 }));
    expect(text()).toContain('Otevírám soutěž: fotka 1 z 3');
    expect(calls).toEqual([]);
    await result.end({ status: 'opened', competition, photoProblems: [] });
    await settle();
    expect(calls).toEqual(['file closed', 'deleted comp-old', 'shown']);
  });

  // Review of 2026-12-29: what the page knew when it was loaded decided about the deletion.
  it('asks again when somebody has worked in the empty competition meanwhile', async () => {
    now = { ...WORKED_IN, isEmpty: true };
    await showOpen({ replaces: OLD });
    expect(text()).toContain('Prázdná soutěž');
    now = { stamp: '2', isEmpty: false, openIn: ['editor'] };
    await press('open');
    await settle();
    expect(openProject).not.toHaveBeenCalled();
    expect(text()).toContain('se mezitím změnila');
    expect(text()).toContain('na jiné kartě (Foto editor)');
    expect(button('save-first')).not.toBeNull();
    await press('open'); // knowing it all now
    await settle();
    expect(calls).toEqual(['opened', 'file closed', 'deleted comp-old', 'shown']);
  });

  it('asks again when it was changed or opened elsewhere after it was saved', async () => {
    for (const later of [{ ...WORKED_IN, stamp: '2' }, { ...WORKED_IN, openIn: ['editor' as const] }]) {
      now = WORKED_IN;
      await showOpen({ replaces: OLD, file: { ...file } });
      await press('save-first');
      await settle();
      await press('write');
      await settle();
      now = later;
      await press('continue');
      await settle();
      expect(text()).toContain('se mezitím změnila');
      expect(openProject).not.toHaveBeenCalled();
    }
  });

  it('counts a change made while the file was being prepared, and not one before it', async () => {
    await showOpen({ replaces: OLD });
    now = { ...WORKED_IN, stamp: '2' };
    vi.mocked(saveProject).mockImplementation(async () => { now = { ...WORKED_IN, stamp: '3' }; return saved; });
    await press('save-first');
    await settle();
    await press('write');
    await settle();
    await press('continue');
    await settle();
    expect(openProject).not.toHaveBeenCalled();
    vi.mocked(saveProject).mockResolvedValue(saved);
    await press('save-first');
    await settle();
    await press('write');
    await settle();
    await press('continue');
    await settle();
    expect(calls).toEqual(['opened', 'file closed', 'deleted comp-old', 'shown']);
  });

  it('keeps one that changed at the very last moment, and says so', async () => {
    const remove = vi.fn(async () => 'changed' as const);
    await showOpen({ replaces: { ...OLD, remove } });
    await press('open');
    await settle();
    expect(remove).toHaveBeenCalledWith(WORKED_IN);
    expect(calls).toEqual(['opened', 'file closed', 'shown, old stayed: changed']);
  });

  // Review of 2026-12-29: "Ruším…" was on screen, and the old competition was deleted.
  it('cannot be cancelled any more once the last step has started', async () => {
    const result = later<OpenProjectResult>();
    let options!: OpenProjectOptions;
    vi.mocked(openProject).mockImplementation((_storage, _project, given) => { options = given!; return result.promise; });
    await showOpen({ replaces: OLD });
    await press('open');
    await act(async () => {
      options.onLastStep!();
      button('cancel')!.click(); // before the page could draw the button switched off
    });
    expect(options.signal!.aborted).toBe(false);
    expect(text()).toContain('Dokončuji otevření…');
    expect(button('cancel')!.disabled).toBe(true);
    await result.end({ status: 'opened', competition, photoProblems: [] });
    await settle();
    expect(calls).toEqual(['file closed', 'deleted comp-old', 'shown']);
  });

  it('never deletes the old one when the page took the dialog away', async () => {
    const result = later<OpenProjectResult>();
    vi.mocked(openProject).mockReturnValue(result.promise);
    await showOpen({ replaces: OLD });
    await press('open');
    await act(async () => root.render(null));
    await result.end({ status: 'opened', competition, photoProblems: [] });
    await settle();
    expect(calls).not.toContain('deleted comp-old');
  });

  // Review of 2026-12-29: a retry that can never work.
  it('offers no second try with a file that can no longer be read', async () => {
    vi.mocked(openProject).mockResolvedValue({ status: 'unreadable', message: 'x', cleanedUp: true });
    await showOpen({ replaces: OLD });
    await press('open');
    await settle();
    expect(text()).toContain('Během otevírání se změnil');
    expect(button('retry')).toBeNull();
    expect(calls).toEqual([]);
  });

  it.each<[string, OpenProjectResult]>([
    ['Pro soutěž není dost místa', { status: 'not-enough-space', neededBytes: 9e8, freeBytes: 1e6, cleanedUp: true }],
    ['Soutěž se nepodařilo otevřít', { status: 'write-failed', message: 'x', cleanedUp: true }],
    ['Seznam soutěží se nepodařilo načíst', { status: 'list-unavailable', message: 'x' }],
    ['nedokončených dat se nepodařilo smazat', { status: 'cancelled', cleanedUp: false }],
  ])('keeps the old competition and offers another try: %s', async (words, result) => {
    vi.mocked(openProject).mockResolvedValue(result);
    await showOpen({ replaces: OLD });
    await press('open');
    await settle();
    expect(text()).toContain(words);
    expect(text()).toContain('Vaše uložené soutěže zůstaly beze změny.');
    expect(button('retry')).not.toBeNull();
    await press('cancel');
    expect(calls).toEqual(['file closed', 'closed']);
  });

  it('cancelling waits until what was written is gone', async () => {
    const result = later<OpenProjectResult>();
    let signal!: AbortSignal;
    vi.mocked(openProject).mockImplementation((_storage, _project, given) => { signal = given!.signal!; return result.promise; });
    await showOpen({ replaces: OLD });
    await press('open');
    await press('cancel');
    expect(signal.aborted).toBe(true);
    expect(text()).toContain('Ruším…');
    expect(calls).toEqual([]);
    await result.end({ status: 'cancelled', cleanedUp: true });
    expect(calls).toEqual(['file closed', 'closed']);
  });

  it('says that the old one stayed when it cannot be deleted', async () => {
    await showOpen({ replaces: { ...OLD, remove: async () => { throw new Error('locked'); } } });
    await press('open');
    await settle();
    expect(calls).toEqual(['opened', 'file closed', 'shown, old stayed: failed']);
  });

  it('saves the old one first, under a name that is not that of the opened file', async () => {
    vi.mocked(saveProject).mockResolvedValue({ ...saved, fileName: 'Plzeň 2026-12-29.zip' });
    await showOpen({ replaces: OLD, file: { ...file, name: 'Plzeň 2026-12-29.zip' } });
    await press('save-first');
    await settle();
    expect(vi.mocked(saveProject).mock.calls[0][1]).toBe('comp-old');
    expect(text()).toContain('Nepřepište přitom soubor „Plzeň 2026-12-29.zip“');
    await press('cancel'); // back to the question
    expect(text()).toContain('smaže');
    await press('save-first');
    await settle();
    await press('write');
    await settle();
    expect(vi.mocked(writeInBrowser).mock.calls[0][1]).toMatch(/^Plzeň 2026-12-29 \d\d-\d\d\.zip$/);
    expect(calls).toEqual([]);
    await press('continue');
    await settle();
    expect(calls).toEqual(['opened', 'file closed', 'deleted comp-old', 'shown']);
  });

  // Review of 2026-12-29: the browser was still reading the photos when they were deleted.
  // The download ended as cancelled, and neither copy existed.
  it('deletes nothing after a download, whose end nobody knows', async () => {
    vi.mocked(writeInBrowser).mockResolvedValue({ status: 'handed-over', fileName: 'a.zip' });
    await showOpen({ replaces: OLD });
    await press('save-first');
    await settle();
    await press('write');
    await settle();
    expect(text()).toContain('zůstane mezi staršími soutěžemi');
    await press('continue');
    await settle();
    expect(calls).toEqual(['opened', 'file closed', 'shown, old stayed: download']);
    expect(vi.mocked(openProject).mock.calls[0][2].replaces).toBeUndefined(); // both names are taken
  });

  it('does not offer to save an empty one', async () => {
    now = { ...WORKED_IN, isEmpty: true };
    await showOpen({ replaces: OLD });
    expect(text()).toContain('Prázdná soutěž „Plzeň“ se přitom smaže.');
    expect(button('save-first')).toBeNull();
  });

  it('lists missing photos and leaves the decision to the user', async () => {
    const photoProblems = [{ photoId: '1', filename: 'IMG_7.jpg', reason: 'damaged' as const }];
    vi.mocked(checkProjectFile).mockResolvedValue({ status: 'ok', project: { ...project, photoProblems } });
    await showOpen();
    expect(text()).toContain('IMG_7.jpg – je poškozená');
    expect(openProject).not.toHaveBeenCalled();
    await press('open');
    expect(vi.mocked(openProject).mock.calls[0][2]).toMatchObject({ acceptMissingPhotos: true });
  });

  it.each<[CheckProjectResult, string]>([
    [{ status: 'not-a-project' }, 'Tohle není uložená soutěž'],
    [{ status: 'newer-format', formatVersion: 2 }, 'Soubor je z novější verze aplikace'],
    [{ status: 'damaged', message: 'x' }, 'Soubor je poškozený'],
  ])('refuses a wrong file before it asks about anything: %o', async (result, words) => {
    vi.mocked(checkProjectFile).mockResolvedValue(result);
    await showOpen({ replaces: OLD });
    expect(text()).toContain(words);
    expect(text()).not.toContain('smaže');
    expect(button('open')).toBeNull();
    await press('cancel');
    expect(calls).toEqual(['file closed', 'closed']);
  });
});

describe('starting a new competition', () => {
  const show = () => act(async () => root.render(
    <StartNewDialog locale="cz" storage={storage} competition={OLD} onContinue={() => calls.push('continued')} onClose={() => calls.push('closed')} />,
  ));

  it('has three choices', async () => {
    await show();
    expect([...document.querySelectorAll('[role="dialog"] button')].map((b) => b.textContent)).toEqual(['Zrušit', 'Pokračovat bez uložení', 'Uložit a pokračovat']);
    await press('cancel');
    await press('skip');
    expect(calls).toEqual(['closed', 'continued']);
  });

  it('continues after saving, and returns to the choices when saving is given up', async () => {
    await show();
    await press('save-first');
    await settle();
    await press('cancel');
    expect(button('skip')).not.toBeNull();
    await press('save-first');
    await settle();
    await press('write');
    await settle();
    await press('continue');
    expect(calls).toEqual(['continued']);
  });
});
