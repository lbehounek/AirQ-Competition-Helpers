/**
 * Every status of the API has words of its own, in both languages. The tables below are
 * typed by the statuses, so a new one does not compile here without a text.
 */
import { describe, expect, it } from 'vitest';
import {
  describeCheckFailure, describeOpenFailure, describeSaveFailure, describeWriteFailure, openWarnings, photoLines, saveWarnings,
  type CheckFailure, type Notice, type OpenFailure, type SavedProject, type SaveFailure, type WriteFailure,
} from '../src/screens/describe';
import type { CheckedProject, PhotoProblem } from '../src/index';
import cs from '../src/screens/cs.json';
import en from '../src/screens/en.json';

const MB = 1024 * 1024;
const nothingLost = { all: false, names: [] };
const web = { isWindows: false };
const windows = { isWindows: true };
const text = ({ title, lines, photos = [] }: Notice) => [title, ...lines, ...photos].filter(Boolean).join(' | ');
/** The same key paths, for comparing the two languages. */
const keys = (value: object, prefix = ''): string[] =>
  Object.entries(value).flatMap(([key, inner]) => (typeof inner === 'string' ? [prefix + key] : keys(inner as object, `${prefix}${key}.`)));
const at = (texts: object, key: string) => key.split('.').reduce<unknown>((level, part) => (level as Record<string, unknown>)[part], texts) as string;

describe('texts', () => {
  it('exist in both languages with the same values to fill in', () => {
    expect(keys(cs)).toEqual(keys(en));
    const filled = (value: string) => [...new Set(value.match(/\{\{\w+\}\}/g))].sort();
    for (const key of keys(cs)) expect([key, filled(at(cs, key))]).toEqual([key, filled(at(en, key))]);
  });

  it('are formal and plain', () => {
    const czech = keys(cs).map((key) => at(cs, key)).join('\n');
    // Not \b, which takes "ž" for the end of a word.
    expect(czech).not.toMatch(/(?<!\p{L})(jsi|tvoje|tvůj|můžeš|zkus|vyber|otevři|ulož)(?!\p{L})/iu);
    expect(czech).not.toMatch(/JSON|OPFS|CRC|index|session|API/);
  });
});

/** Both languages say something, nothing is left to fill in. Returns the Czech text. */
function say(run: (locale: 'cz' | 'en') => Notice): string {
  const [czech, english] = [text(run('cz')), text(run('en'))];
  for (const words of [czech, english]) {
    expect(words.length).toBeGreaterThan(10);
    expect(words).not.toMatch(/\{\{|undefined|null|NaN|internal/);
  }
  expect(czech).not.toBe(english);
  return czech;
}

type ByStatus<T extends { status: string }> = { [S in T['status']]: [Extract<T, { status: S }>, string | RegExp] };
const cases = <T extends { status: string }>(table: ByStatus<T>) => Object.values(table) as Array<[T, string | RegExp]>;

describe('saving', () => {
  it.each(cases<SaveFailure>({
    unsaved: [{ status: 'unsaved' }, /Poslední změny se nepodařilo uložit.*proto jsme ho nevytvořili/],
    unreadable: [{ status: 'unreadable', part: 'map', reason: 'io', message: 'internal' }, /nepodařilo přečíst.*data mapy.*nevytvořili/],
    'nothing-to-save': [{ status: 'nothing-to-save' }, 'Není co uložit'],
    'too-large': [{ status: 'too-large' }, /příliš velká.*4 GB/],
    failed: [{ status: 'failed', message: 'internal' }, /nepodařilo připravit.*zůstala beze změny/],
  }))('says why there is no file: %o', (failure, expected) => {
    expect(say((locale) => describeSaveFailure(locale, failure))).toMatch(expected);
  });

  it.each(['editor', 'map', 'route', 'map-picks', 'variants'] as const)('names the unreadable part: %s', (part) => {
    const damaged = say((locale) => describeSaveFailure(locale, { status: 'unreadable', part, reason: 'damaged', message: 'internal' }));
    expect(damaged).toContain(cs.saveFailed.part[part]);
    expect(damaged).toContain('poškozená');
  });

  it.each(cases<WriteFailure>({
    'not-enough-space': [{ status: 'not-enough-space', neededBytes: 840 * MB, freeBytes: 12.5 * MB }, /není dost místa.*Potřeba je 840 MB, volných je 13 MB.*odstranili/],
    failed: [{ status: 'failed', message: 'internal' }, /nepodařilo zapsat.*zůstala beze změny/],
  }))('says why the file is not on the disk: %o', (failure, expected) => {
    expect(say((locale) => describeWriteFailure(locale, failure))).toMatch(expected);
  });

  it('does not invent the free space a browser does not tell', () => {
    const words = say((locale) => describeWriteFailure(locale, { status: 'not-enough-space', neededBytes: 2.5 * 1024 * MB, freeBytes: null }));
    expect(words).toContain('Potřeba je 2,5 GB.');
    expect(words).not.toContain('volných');
  });

  const saved: SavedProject = {
    status: 'saved', file: new Blob([]), fileName: 'a.zip', photoCount: 1,
    photoProblems: [], editsLost: [], valuesLost: [], leftBehind: [], layoutUnknown: false, originalRouteLost: false, lostVariants: nothingLost,
  };
  it('has nothing to warn about when the file is whole', () => {
    expect(saveWarnings('cz', saved)).toEqual([]);
  });
  it.each<[Partial<SavedProject>, RegExp]>([
    [{ photoProblems: [{ photoId: '1', filename: 'IMG_1.jpg', reason: 'missing' }] }, /v souboru nebudou.*IMG_1\.jpg – soubor fotky chybí/],
    [{ editsLost: [{ photoId: '2', filename: 'IMG_2.jpg' }, { photoId: '3', filename: '' }] }, /ořez, písmeno.*IMG_2\.jpg \| fotka bez názvu/],
    [{ valuesLost: ['editor', 'map', 'list'] }, /Foto editor, Trať a fotky, název a disciplína soutěže/],
    [{ layoutUnknown: true }, /na šířku, nebo na výšku/],
    [{ originalRouteLost: true }, /původní soubor se ztratil/],
    [{ lostVariants: { all: false, names: ['A – po silnici', ''] } }, /varianty trati jsou poškozené a v souboru nebudou.*A – po silnici.*varianta bez názvu/],
    [{ lostVariants: { all: true, names: [] } }, /Varianty trati jsou poškozené a v souboru nebudou\. Trať a fotky v něm budou/],
  ])('warns before the file is written: %o', (part, expected) => {
    const notices = (locale: 'cz' | 'en') => saveWarnings(locale, { ...saved, ...part } as SavedProject);
    expect(notices('cz')).toHaveLength(1);
    expect(notices('cz')[0].severity).toBe('warning');
    expect(say((locale) => notices(locale)[0])).toMatch(expected);
  });
  it('says that another tab may hold newer changes', () => {
    expect(say((locale) => saveWarnings(locale, saved, ['editor', 'map'])[0])).toContain('(Foto editor, Trať a fotky)');
  });
});

describe('opening', () => {
  it.each(cases<CheckFailure>({
    'not-a-project': [{ status: 'not-a-project' }, 'Tohle není uložená soutěž'],
    'newer-format': [{ status: 'newer-format', formatVersion: 9 }, /novější verze.*Načtěte stránku znovu/],
    damaged: [{ status: 'damaged', message: 'internal' }, 'Soubor je poškozený'],
    'too-large': [{ status: 'too-large' }, 'Soubor je příliš velký'],
    unreadable: [{ status: 'unreadable', message: 'internal' }, /nepodařilo přečíst.*OneDrivu/],
    'unsupported-browser': [{ status: 'unsupported-browser' }, 'Aktualizujte prohlížeč'],
  }))('says why the file cannot be opened: %o', (failure, expected) => {
    expect(say((locale) => describeCheckFailure(locale, failure, web))).toMatch(expected);
  });
  it('sends a Windows user for a new version of the app, not of the page', () => {
    const words = say((locale) => describeCheckFailure(locale, { status: 'newer-format', formatVersion: 9 }, windows));
    expect(words).toContain('Nainstalujte novou verzi aplikace');
    expect(words).not.toContain('stránku');
  });

  it.each(cases<OpenFailure>({
    'not-enough-space': [{ status: 'not-enough-space', neededBytes: 840 * MB, freeBytes: 120 * MB, cleanedUp: true }, /není dost místa.*Potřeba je 840 MB, volných je 120 MB/],
    cancelled: [{ status: 'cancelled', cleanedUp: false }, 'Otevírání je zrušené'],
    'list-unavailable': [{ status: 'list-unavailable', message: 'internal' }, /Seznam soutěží se nepodařilo načíst.*prohlížeč/],
    'write-failed': [{ status: 'write-failed', message: 'internal', cleanedUp: true }, 'Soutěž se nepodařilo otevřít'],
    unreadable: [{ status: 'unreadable', message: 'internal', cleanedUp: true }, /nepodařilo přečíst.*Během otevírání se změnil/],
  }))('says why the competition is not open, and that nothing was lost: %o', (failure, expected) => {
    const words = say((locale) => describeOpenFailure(locale, failure, web));
    expect(words).toMatch(expected);
    expect(words).toContain('Vaše uložené soutěže zůstaly beze změny.');
    const isWhole = !('cleanedUp' in failure) || failure.cleanedUp;
    expect(words.includes('nedokončených dat')).toBe(!isWhole);
  });
  // Decision of 2026-12-30: opening deletes nothing, so the way to more space is named.
  it('says that a competition may be deleted to make space', () => {
    const failure: OpenFailure = { status: 'not-enough-space', neededBytes: MB, freeBytes: 0, cleanedUp: true };
    expect(say((locale) => describeOpenFailure(locale, failure, web))).toContain('Smažte soutěž, kterou už nepotřebujete');
  });
  // 2026-12-31: it asked for another try, which could not help while the other tab was open.
  it.each<OpenFailure>([
    { status: 'list-unavailable', message: 'internal', busy: true },
    { status: 'write-failed', message: 'internal', cleanedUp: true, busy: true },
  ])('says that another tab is in the way: %o', (failure) => {
    expect(say((locale) => describeOpenFailure(locale, failure, web))).toMatch(/drží jiná karta.*Zavřete ostatní karty/);
  });
  it('does not mention tabs and a browser on Windows', () => {
    const failure: OpenFailure = { status: 'list-unavailable', message: 'internal' };
    expect(say((locale) => describeOpenFailure(locale, failure, windows))).toMatch(/restartujte aplikaci/);
    expect(text(describeOpenFailure('cz', failure, windows))).not.toMatch(/kart|prohlížeč/);
  });

  it('lists the missing photos and says what can be done', () => {
    const project = { discipline: 'rally', photoProblems: [{ filename: 'IMG_1.jpg', reason: 'damaged' }], lostVariants: nothingLost } as unknown as CheckedProject;
    expect(openWarnings('cz', project)).toHaveLength(1);
    expect(say((locale) => openWarnings(locale, project)[0])).toMatch(/nahrát je pak znovu.*IMG_1\.jpg – je poškozená/);
    expect(openWarnings('cz', { ...project, photoProblems: [] })).toEqual([]);
  });
  it.each([
    [{ all: false, names: ['B'] }, /Tyto varianty.*neotevřou se.*Trať a fotky jsou v pořádku.*B$/],
    [{ all: true, names: [] }, /Varianty trati jsou v souboru poškozené.*Trať a fotky jsou v pořádku/],
  ])('asks before opening without damaged variants: %o', (lostVariants, expected) => {
    const project = { discipline: 'rally', photoProblems: [], lostVariants } as unknown as CheckedProject;
    expect(openWarnings('cz', project)).toHaveLength(1);
    expect(say((locale) => openWarnings(locale, project)[0])).toMatch(expected);
  });
  it('says that the discipline is not known', () => {
    const project = { photoProblems: [], lostVariants: nothingLost } as unknown as CheckedProject;
    expect(say((locale) => openWarnings(locale, project)[0])).toContain('otevře jako Rally');
  });
});

it('has a reason for every problem of a photo', () => {
  const reasons: Record<PhotoProblem['reason'], string> = {
    missing: 'soubor fotky chybí', unreadable: 'nejde přečíst', damaged: 'je poškozená', 'not-a-photo': 'není to JPG ani PNG',
    'too-large': 'je větší než 200 MB', unusable: 'poškozený záznam na mapě',
  };
  const problems = Object.keys(reasons).map((reason) => ({ photoId: 'a', filename: 'a.jpg', reason }) as PhotoProblem);
  expect(photoLines('cz', problems)).toEqual(Object.values(reasons).map((reason) => `a.jpg – ${reason}`));
  expect(new Set(photoLines('en', problems)).size).toBe(problems.length);
});
