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
import type { SafeReadStorage } from '@airq/shared-storage';
import { checkProjectFile, type CheckedProject, type CheckProjectResult } from '../src/checkProject';
import { openProject, type OpenProjectOptions, type OpenProjectResult } from '../src/openProject';
import { writeInBrowser, type PickedFile, type WriteResult } from '../src/outside';
import { saveProject, type SaveProjectOptions, type SaveProjectResult } from '../src/saveProject';
import { OpenProjectDialog, SaveProjectDialog, StartNewDialog } from '../src/screens/index';

vi.mock('../src/saveProject', () => ({ saveProject: vi.fn() }));
vi.mock('../src/checkProject', () => ({ checkProjectFile: vi.fn() }));
vi.mock('../src/openProject', () => ({ openProject: vi.fn() }));
vi.mock('../src/outside', () => ({ writeInBrowser: vi.fn(), writeOnWindows: vi.fn() }));
vi.mock('@airq/shared-storage', () => ({ appsWithOpenCompetition: vi.fn(async () => []) }));

const storage = {} as SafeReadStorage;
const saved: Extract<SaveProjectResult, { status: 'saved' }> = {
  status: 'saved', file: new Blob(['zip']), fileName: 'Plzeň.zip', photoCount: 3,
  photoProblems: [], editsLost: [], valuesLost: [], leftBehind: [], layoutUnknown: false, originalRouteLost: false,
};
const project = { name: 'Ze souboru', discipline: 'rally', savedAt: '2026-12-29T12:00:00.000Z', photoCount: 3, photoProblems: [], leftBehind: [] } as unknown as CheckedProject;
const competition = { id: 'comp-new', name: 'Ze souboru' } as CompetitionMetadata;
const OLD = { id: 'comp-old', name: 'Plzeň', isEmpty: false };

let root: Root;
/** What happened outside the dialog, in order. */
let calls: string[];
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  vi.spyOn(console, 'error').mockImplementation(() => {});
  calls = [];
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
      deleteCompetition={async (id) => { calls.push(`deleted ${id}`); }}
      onOpened={({ oldStayed }) => calls.push(oldStayed ? 'shown, old stayed' : 'shown')}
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

  it.each<[WriteResult, string]>([
    [{ status: 'written', fileName: 'a.zip' }, 'Pokračovat'],
    [{ status: 'handed-over', fileName: 'a.zip' }, 'Soubor mám, pokračovat'],
  ])('goes on only after a click, with words that fit what is known: %o', async (written, label) => {
    vi.mocked(writeInBrowser).mockResolvedValue(written);
    await showSave({ onContinue: () => calls.push('continued') });
    await press('write');
    await settle();
    expect(calls).toEqual([]);
    expect(button('continue')!.textContent).toBe(label);
    await press('continue');
    expect(calls).toEqual(['continued']);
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
    await showOpen({ replaces: OLD, deleteCompetition: async () => { throw new Error('locked'); } });
    await press('open');
    await settle();
    expect(calls).toEqual(['opened', 'file closed', 'shown, old stayed']);
  });

  it('saves the old one first, and goes on only when the user has the file', async () => {
    vi.mocked(writeInBrowser).mockResolvedValue({ status: 'handed-over', fileName: 'a.zip' });
    await showOpen({ replaces: OLD });
    await press('save-first');
    await settle();
    expect(vi.mocked(saveProject).mock.calls[0][1]).toBe('comp-old');
    await press('write');
    await settle();
    expect(calls).toEqual([]);
    await press('cancel'); // back to the question
    expect(text()).toContain('smaže');
    await press('save-first');
    await settle();
    await press('write');
    await settle();
    await press('continue');
    await settle();
    expect(calls).toEqual(['opened', 'file closed', 'deleted comp-old', 'shown']);
  });

  it('does not offer to save an empty one', async () => {
    await showOpen({ replaces: { ...OLD, isEmpty: true } });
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
