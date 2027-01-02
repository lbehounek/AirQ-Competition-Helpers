// @vitest-environment jsdom
/**
 * What the screens do with every outcome of the rules: that each wait is visible and has a
 * way back, that nothing is sent without the question it needs, and that every state has
 * its words in both languages. The rules themselves are replaced here (they are tested
 * against the stand-in for Google in backUp.test.ts); the real page runs in Chromium
 * (landing/e2e-web/drive-backup.spec.ts).
 */
import { act, type ReactNode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SafeReadStorage } from '@airq/shared-storage';
import { backUp, type BackUpOptions, type BackUpResult } from '../src/backUp';
import { downloadBackup, isSafelyBackedUp, listBackups, type BackupEntry } from '../src/backups';
import { loadRecord, type BackupRecord } from '../src/record';
import { DriveError, type AccountState, type DriveAccount, type DriveFile, type SignInResult } from '../src/types';
import cs from '../src/screens/cs.json';
import en from '../src/screens/en.json';
import {
  BackUpDialog, BackupCard, BackupLine, describeBackup, DisconnectDialog, driveTexts, isPersonalAccount, OpenFromDriveDialog, progressSizes,
  SignOutDialog, sizeText, whenText, type BackupView,
} from '../src/screens/index';

vi.mock('../src/backUp', async (original) => ({ ...(await original<object>()), backUp: vi.fn() }));
vi.mock('../src/backups', () => ({ listBackups: vi.fn(), downloadBackup: vi.fn(), isSafelyBackedUp: vi.fn() }));
vi.mock('../src/record', async (original) => ({ ...(await original<object>()), loadRecord: vi.fn() }));
vi.mock('@airq/shared-storage', async (original) => ({ ...(await original<object>()), appsWithOpenCompetition: vi.fn(async () => []) }));
const { appsWithOpenCompetition } = await import('@airq/shared-storage');

const storage = {} as SafeReadStorage;
/**
 * A personal account, by its domain. One letter before the @ on purpose: Gmail gives out
 * no address that short, so this is nobody's.
 */
const PERSONAL = 'x@gmail.com';
const ABOUT = { accountId: '0123456789', email: PERSONAL, limit: 15 * 1024 ** 3, usage: 4 * 1024 ** 3 };
const FILE: DriveFile = { id: '1AbCdEfGhIjKlMnOp', name: 'AirQ záloha K7M2.zip', isFolder: false, size: 64 * 1024 ** 2, modifiedTime: '2027-01-01T13:02:00.000Z', trashed: false, exposed: false, limited: false, revision: null, props: {} };
const RECORD: BackupRecord = { v: 1, account: ABOUT.accountId, fileId: FILE.id, code: 'K7M2', run: 'a'.repeat(24), at: FILE.modifiedTime, size: FILE.size, mark: 'abcd' };
const DONE: BackUpResult = { status: 'backed-up', record: RECORD, file: FILE, exposedAfter: false };
const ENTRY: BackupEntry = { fileId: FILE.id, code: 'K7M2', name: 'Jarní rally Hosín 2027', run: 'a'.repeat(24), when: FILE.modifiedTime, from: 'windows', size: FILE.size, isNewer: false, exposed: false };

/** An account the test moves between its states by hand. */
function fakeAccount(start: AccountState = { status: 'signed-in', about: ABOUT }) {
  let state = start;
  const listeners = new Set<() => void>();
  const show = (next: AccountState) => { state = next; for (const listener of listeners) listener(); };
  let endSignIn: ((result: SignInResult) => void) | null = null;
  const account: DriveAccount = {
    getState: () => state,
    subscribe: (listener) => { listeners.add(listener); return () => { listeners.delete(listener); }; },
    signIn: vi.fn(() => {
      show({ status: 'signing-in' });
      return new Promise<SignInResult>((resolve) => {
        endSignIn = (result) => { show(result.status === 'signed-in' ? { status: 'signed-in', about: result.about } : { status: 'signed-out' }); resolve(result); };
      });
    }),
    cancelSignIn: vi.fn(() => endSignIn?.({ status: 'cancelled' })),
    signOut: vi.fn(async () => show({ status: 'signed-out' })),
    disconnect: vi.fn(async () => { show({ status: 'signed-out' }); return true; }),
    send: {} as DriveAccount['send'],
  };
  return { account, show, answer: (result: SignInResult) => act(async () => endSignIn?.(result)) };
}

let root: Root;
let calls: string[];
beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  calls = [];
  root = createRoot(document.body.appendChild(document.createElement('div')));
  vi.mocked(backUp).mockResolvedValue(DONE);
  vi.mocked(listBackups).mockResolvedValue([ENTRY]);
  vi.mocked(downloadBackup).mockResolvedValue(new Blob(['zip']));
  vi.mocked(isSafelyBackedUp).mockResolvedValue(true);
  vi.mocked(loadRecord).mockResolvedValue(RECORD);
  vi.mocked(appsWithOpenCompetition).mockResolvedValue([]);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.replaceChildren();
  vi.clearAllMocks();
  vi.unstubAllGlobals();
});

const show = (node: ReactNode) => act(async () => root.render(node));
const text = () => document.body.textContent ?? '';
const button = (action: string) => document.querySelector<HTMLElement>(`[data-action="${action}"]`);
const press = (action: string) => act(async () => button(action)!.click());
const settle = () => act(async () => { await new Promise((done) => setTimeout(done)); });
function later<T>() {
  let end!: (value: T) => void;
  return { promise: new Promise<T>((resolve) => { end = resolve; }), end: (value: T) => act(async () => end(value)) };
}

describe('the texts', () => {
  const keys = (level: object, prefix = ''): string[] => Object.entries(level).flatMap(([key, value]) => (typeof value === 'string' ? [`${prefix}${key}`] : keys(value, `${prefix}${key}.`)));
  const placeholders = (value: string) => (value.match(/\{\{\w+\}\}/g) ?? []).sort().join();
  const at = (level: object, key: string) => key.split('.').reduce<unknown>((inner, part) => (inner as Record<string, unknown>)[part], level) as string;

  it('exist in both languages, with the same values filled in', () => {
    expect(keys(cs)).toEqual(keys(en));
    for (const key of keys(cs)) expect(placeholders(at(cs, key)), key).toBe(placeholders(at(en, key)));
  });

  it('address the user formally in Czech and never with an exclamation', () => {
    for (const key of keys(cs)) {
      expect(at(cs, key), key).not.toMatch(/\b(klikni|zkus|počkej|nech|otevři|přihlas se|zavři|uvolni|máš|tvůj|tvoje|jsi)\b/i);
      expect(at(cs, key), key).not.toContain('!');
    }
  });

  it('say the texts of the design word for word', () => {
    const t = driveTexts('cz');
    expect(t('signIn.waiting')).toBe('Přihlašování… Pokračujte v okně Googlu.');
    expect(t('action.backUp')).toBe('Zálohovat na Disk Google');
    expect(t('account.openFromDrive')).toBe('Otevřít z Disku Google');
    expect(t('google.signIn')).toBe('Přihlásit se přes Google');
    expect(driveTexts('en')('google.signIn')).toBe('Sign in with Google');
  });

  it('write a time as short as it stays clear', () => {
    const now = new Date(2027, 0, 1, 18, 0);
    expect(whenText('cz', new Date(2027, 0, 1, 14, 2).toISOString(), now)).toBe('dnes 14:02');
    expect(whenText('cz', new Date(2026, 11, 28, 14, 5).toISOString(), now)).toMatch(/^28\. 12\. 2026 14:05$/);
    expect(whenText('cz', new Date(2027, 0, 1, 14, 5).toISOString(), new Date(2027, 2, 1))).toMatch(/^1\. 1\. 14:05$/);
    expect(whenText('en', new Date(2027, 0, 1, 14, 2).toISOString(), now)).toBe('today 14:02');
    expect(whenText('cz', 'never', now)).toBe('');
  });

  it('write sizes as Drive does', () => {
    expect(sizeText('cz', 64 * 1024 ** 2)).toBe('64 MB');
    expect(sizeText('cz', 11.4 * 1024 ** 3)).toBe('11,4 GB');
    expect(sizeText('en', 11.4 * 1024 ** 3)).toBe('11.4 GB');
    expect(sizeText('cz', 300)).toBe('0,1 MB');
    expect(progressSizes('cz', 24 * 1024 ** 2, 64 * 1024 ** 2)).toEqual({ sent: '24', total: '64 MB' });
    expect(isPersonalAccount(PERSONAL)).toBe(true);
    expect(isPersonalAccount('jana@aeroklub.example')).toBe(false);
  });
});

describe('the line of one competition', () => {
  const views: BackupView[] = [
    { at: 'local' }, { at: 'backed-up', when: FILE.modifiedTime, code: 'K7M2', fileId: FILE.id }, { at: 'changed', when: FILE.modifiedTime, code: 'K7M2' },
    { at: 'failed', when: FILE.modifiedTime, reason: 'failed' }, { at: 'failed', when: null, reason: 'failed' }, { at: 'failed', when: null, reason: 'full' },
    { at: 'exposed', when: null, fileId: FILE.id }, { at: 'gone' }, { at: 'other-account' }, { at: 'newer', when: FILE.modifiedTime, from: 'windows', fileId: FILE.id },
    { at: 'sending', progress: null }, { at: 'sending', progress: { phase: 'reading', done: 1, total: 3 } },
    { at: 'sending', progress: { phase: 'sending', sent: 24 * 1024 ** 2, total: 64 * 1024 ** 2, waiting: false } },
    { at: 'sending', progress: { phase: 'sending', sent: 24 * 1024 ** 2, total: 64 * 1024 ** 2, waiting: true } },
  ];

  it.each(['cz', 'en'] as const)('has words and an icon for every state in %s, and an icon on every button', (locale) => {
    for (const view of views) {
      for (const signedIn of [true, false]) {
        const shown = describeBackup(locale, view, signedIn);
        expect(shown.text.length, JSON.stringify(view)).toBeGreaterThan(5);
        expect(shown.text).not.toMatch(/\{\{|undefined|NaN/);
        expect(shown.icon).toBeTruthy();
        for (const action of shown.actions) expect(action.icon && action.label).toBeTruthy();
      }
    }
  });

  it('says the states in the words of the design', () => {
    const say = (view: BackupView) => describeBackup('cz', view, true).text;
    expect(say(views[1]!)).toMatch(/^Zálohováno /);
    expect(say(views[6]!)).toBe('Někdo sdílí soubor nebo složku se zálohami, novou zálohu jsme neposlali.');
    expect(say(views[13]!)).toBe('Čekáme na připojení, odesláno 24 z 64 MB');
    expect(say(views[12]!)).toBe('Zálohujeme… 38 %');
    expect(say(views[3]!)).toMatch(/^Záloha se nepodařila\. Poslední je z /);
  });

  it('offers what needs Drive only to somebody signed in, and is quiet when there is nothing to do', async () => {
    expect(describeBackup('cz', { at: 'local' }, false).actions).toEqual([]);
    expect(describeBackup('cz', { at: 'local' }, true).actions.map(({ action }) => action)).toEqual(['back-up']);
    expect(describeBackup('cz', views[1]!, true).actions).toEqual([]);
    expect(describeBackup('cz', views[9]!, false).actions).toEqual([]);
    await show(<BackupLine locale="cz" name="Plzeň" view={views[6]} signedIn onAction={(action) => calls.push(action)} />);
    // The way to the file in Drive opens beside the app, never instead of it.
    const link = button('show-on-drive') as HTMLAnchorElement;
    expect(link.href).toBe(`https://drive.google.com/file/d/${FILE.id}/view`);
    expect(link.target).toBe('_blank');
    expect(link.rel).toBe('noopener noreferrer');
    await press('backup-anyway');
    expect(calls).toEqual(['anyway']);
  });

  it('lets a running backup be stopped even while the page is busy', async () => {
    await show(<BackupLine locale="cz" name="Plzeň" view={views[12]} signedIn disabled onAction={(action) => calls.push(action)} />);
    expect(document.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('38');
    await press('backup-cancel');
    expect(calls).toEqual(['cancel']);
  });

  it('shows nothing while the state is not known', async () => {
    await show(<BackupLine locale="cz" name="Plzeň" view={undefined} signedIn onAction={() => {}} />);
    expect(text()).toBe('');
  });
});

describe('the card of the start page', () => {
  const card = (account: AccountState, more: Partial<Parameters<typeof BackupCard>[0]> = {}) => show(
    <BackupCard
      locale="cz" account={account} note={null} isDesktop={false} privacyHref="/privacy.html"
      onSignIn={() => calls.push('sign-in')} onCancelSignIn={() => calls.push('cancel')} onOpenFromDrive={() => calls.push('open')}
      onSignOut={() => calls.push('sign-out')} onDisconnect={() => calls.push('disconnect')} {...more}
    />,
  );

  it('says in one sentence what signing in is good for, and that nobody has to', async () => {
    await card({ status: 'signed-out' });
    expect(text()).toContain('Přihlášení slouží jen k záloze soutěží na váš Disk Google a k jejich přenosu mezi webem a Windows.');
    expect(text()).toContain('Nepovinné');
    await press('google-sign-in');
    expect(calls).toEqual(['sign-in']);
  });

  it('shows Google’s button as Google wants it', async () => {
    await card({ status: 'signed-out' });
    const google = button('google-sign-in')!;
    expect(google.textContent).toBe('Přihlásit se přes Google');
    const colours = [...google.querySelectorAll('path')].map((part) => part.getAttribute('fill'));
    expect(colours.sort()).toEqual(['#34A853', '#4285F4', '#EA4335', '#FBBC05']);
    const style = [...document.querySelectorAll('style')].map((sheet) => sheet.textContent).join('');
    expect(style).toMatch(/border:1px solid #747775/);
    expect(style).toMatch(/color:#1F1F1F/);
  });

  it('shows the wait with a way back', async () => {
    await card({ status: 'signing-in' });
    expect(document.querySelector('[role="status"]')!.textContent).toContain('Přihlašování… Pokračujte v okně Googlu.');
    expect(button('google-sign-in')).toBeNull();
    await press('cancel-sign-in');
    expect(calls).toEqual(['cancel']);
    await card({ status: 'signing-in' }, { isDesktop: true });
    expect(text()).toContain('Pokračujte v prohlížeči, který se právě otevřel.');
  });

  it.each([
    ['blocked', 'Prohlížeč okno Googlu neotevřel. Klikněte prosím na tlačítko ještě jednou.'],
    ['denied', 'Bez povolení pro Disk Google zálohovat nejde. Nic se nezměnilo.'],
    ['offline', 'Přihlášení se nepodařilo. Zkontrolujte připojení k internetu a zkuste to znovu.'],
    ['failed', 'Přihlášení se nepodařilo. Zkuste to prosím znovu.'],
  ] as const)('says what to do after a sign-in that was %s', async (note, words) => {
    await card({ status: 'signed-out' }, { note });
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(words);
    expect(button('google-sign-in')).not.toBeNull();
  });

  it('shows who is signed in, the room on Drive and every way out', async () => {
    await card({ status: 'signed-in', about: ABOUT });
    expect(document.querySelector('[data-account]')!.textContent).toBe(ABOUT.email);
    expect(text()).toContain('Na Disku volných 11 GB z 15 GB');
    expect(text()).toContain('Přihlášení platí, dokud je tato stránka otevřená');
    expect(document.querySelector('[data-company-note]')).toBeNull();
    for (const action of ['open-from-drive', 'sign-out', 'disconnect']) await press(action);
    expect(calls).toEqual(['open', 'sign-out', 'disconnect']);
    expect((button('privacy') as HTMLAnchorElement).getAttribute('href')).toBe('/privacy.html');
  });

  it('warns about an account that may have an administrator, and copes with one without a limit', async () => {
    await card({ status: 'signed-in', about: { ...ABOUT, email: 'frantisek.novotny-vondracek.rozhodci@aeroklub-budejovice.example', limit: null } });
    expect(document.querySelector('[data-company-note]')!.textContent).toContain('může se k souborům dostat správce');
    expect(text()).toContain('Disk bez omezení místa');
  });

  it('says how long the sign-in lasts, on the web and in the Windows app', async () => {
    const lasts = () => document.querySelector('[data-sign-in-lasts]')!;
    await card({ status: 'signed-in', about: ABOUT });
    expect(lasts().textContent).toBe('Přihlášení platí, dokud je tato stránka otevřená, nejdéle hodinu.');
    await card({ status: 'signed-in', about: ABOUT }, { isDesktop: true });
    expect(lasts().textContent).toBe('Přihlášení platí, dokud aplikaci nezavřete.');
    await card({ status: 'signed-in', about: ABOUT }, { isDesktop: true, stays: true });
    expect(lasts().textContent).toBe('Na tomto počítači zůstáváte přihlášeni, dokud se neodhlásíte.');
  });

  it('offers to stay signed in only where the system can keep it safely, and only on Windows', async () => {
    await card({ status: 'signed-out' });
    expect(text()).not.toContain('Zůstat přihlášený');
    await card({ status: 'signed-out' }, { isDesktop: true, remember: { on: false, onChange: (on) => calls.push(`remember ${on}`) } });
    const tick = document.querySelector<HTMLInputElement>('input[type="checkbox"]')!;
    expect(tick.checked).toBe(false);
    await act(async () => tick.click());
    expect(calls).toEqual(['remember true']);
  });
});

describe('backing up after a click', () => {
  const open = async (account: DriveAccount, more: Partial<Parameters<typeof BackUpDialog>[0]> = {}) => {
    await show(
      <BackUpDialog
        locale="cz" storage={storage} account={account} competitionId="comp-1" name="Jarní rally Hosín 2027" isDesktop={false}
        onChanged={() => calls.push('changed')} onClose={() => calls.push('closed')} {...more}
      />,
    );
    await settle();
  };
  const options = (): BackUpOptions => vi.mocked(backUp).mock.calls.at(-1)![0];

  it('goes by itself to the end and says which file it is', async () => {
    await open(fakeAccount().account);
    expect(text()).toContain('Jarní rally Hosín 2027');
    expect(text()).toContain('Zazálohováno. Soubor na Disku: AirQ záloha K7M2.zip');
    expect(options()).toMatchObject({ competitionId: 'comp-1' });
    expect(options().automatic).toBeUndefined();
    expect(calls).toEqual(['changed']);
    await press('cancel');
    expect(calls).toEqual(['changed', 'closed']);
  });

  it('shows every step of the wait', async () => {
    const pending = later<boolean>();
    const result = later<BackUpResult>();
    vi.mocked(backUp).mockReturnValue(result.promise);
    await open(fakeAccount().account, { savePending: () => pending.promise });
    expect(text()).toContain('Dokončujeme ukládání posledních změn…');
    expect(backUp).not.toHaveBeenCalled();
    await pending.end(true);
    await settle();
    expect(text()).toContain('Připravujeme soubor…');
    const progress = (value: Parameters<NonNullable<BackUpOptions['onProgress']>>[0]) => act(async () => options().onProgress!(value));
    await progress({ phase: 'reading', done: 2, total: 28 });
    expect(text()).toContain('Čteme fotky 2 z 28');
    await progress({ phase: 'checking' });
    expect(text()).toContain('Kontrolujeme Disk…');
    await progress({ phase: 'sending', sent: 24 * 1024 ** 2, total: 64 * 1024 ** 2, waiting: false });
    expect(text()).toContain('Odesíláme 24 z 64 MB');
    expect(text()).toContain('Nechte prosím stránku otevřenou');
    expect(document.querySelector('[role="progressbar"]')!.getAttribute('aria-valuenow')).toBe('38');
    await progress({ phase: 'sending', sent: 24 * 1024 ** 2, total: 64 * 1024 ** 2, waiting: true });
    expect(text()).toContain('Čekáme na připojení, odesláno 24 z 64 MB');
    await result.end(DONE);
    expect(text()).toContain('Zazálohováno.');
  });

  it('can be cancelled while sending, and waits for the running request to end', async () => {
    const result = later<BackUpResult>();
    vi.mocked(backUp).mockReturnValue(result.promise);
    await open(fakeAccount().account);
    await press('cancel');
    expect(options().signal!.aborted).toBe(true);
    expect(button('cancel')!.textContent).toBe('Ruším…');
    expect(calls).toEqual([]);
    await result.end({ status: 'cancelled' });
    expect(calls).toEqual(['changed', 'closed']);
  });

  it('makes no backup when the last changes could not be saved', async () => {
    await open(fakeAccount().account, { savePending: async () => false });
    expect(text()).toContain('Poslední změny se nepodařilo uložit, proto jsme zálohu nezačali.');
    expect(backUp).not.toHaveBeenCalled();
  });

  it('asks first when another tab has the competition open', async () => {
    vi.mocked(appsWithOpenCompetition).mockResolvedValue(['map']);
    await open(fakeAccount().account);
    expect(text()).toContain('Soutěž máte otevřenou i na jiné kartě');
    expect(backUp).not.toHaveBeenCalled();
    await press('send-anyway');
    await settle();
    expect(backUp).toHaveBeenCalledOnce();
    expect(text()).toContain('Zazálohováno.');
  });

  it('asks before replacing a whole backup with an incomplete one, and then sends the very file it showed', async () => {
    const saved = { status: 'saved', file: new Blob(['zip']), fileName: 'a.zip', photoCount: 3, photoProblems: [{ filename: 'IMG_1.jpg', reason: 'missing' }], editsLost: [], valuesLost: [], leftBehind: [], layoutUnknown: false, originalRouteLost: false, lostVariants: { all: false, names: [] } } as unknown as Extract<BackUpResult, { status: 'incomplete' }>['saved'];
    vi.mocked(backUp).mockResolvedValueOnce({ status: 'incomplete', saved, mark: 'mark-of-then' });
    await open(fakeAccount().account);
    expect(text()).toContain('IMG_1.jpg');
    expect(text()).toContain('V soutěži něco chybí. Záloha by nahradila tu předchozí, úplnou.');
    await press('send-anyway');
    await settle();
    expect(options()).toMatchObject({ allowIncomplete: true, saved, mark: 'mark-of-then' });
    expect(text()).toContain('Zazálohováno.');
  });

  it.each([
    ['file', 'Soubor se zálohou je na Disku sdílený, novou zálohu jsme neposlali.'],
    ['folder', 'Někdo sdílí složku se zálohami, novou zálohu jsme neposlali.'],
  ] as const)('sends nothing into a shared %s until the user says so', async (what, words) => {
    vi.mocked(backUp).mockResolvedValueOnce({ status: 'exposed', what, fileId: FILE.id });
    await open(fakeAccount().account);
    expect(text()).toContain(words);
    expect(options().allowExposed).toBeUndefined();
    expect((button('show-on-drive') as HTMLAnchorElement).target).toBe('_blank');
    await press('send-anyway');
    await settle();
    expect(options().allowExposed).toBe(true);
  });

  it('says when the file turned out shared after it arrived', async () => {
    vi.mocked(backUp).mockResolvedValue({ ...DONE, exposedAfter: true } as BackUpResult);
    await open(fakeAccount().account);
    expect(text()).toContain('Soubor je na Disku sdílený. Kdo k němu má přístup, vidí i řešení.');
  });

  it('says that both versions are kept when another computer has changed the backup', async () => {
    vi.mocked(backUp).mockResolvedValue({ ...DONE, beside: { at: new Date(2026, 11, 28, 14, 5).toISOString(), from: 'windows' } } as BackUpResult);
    await open(fakeAccount().account);
    expect(text()).toMatch(/Na Disku je jiná verze z 28\. 12\. 2026 14:05 \(z Windows\)\. Vaši jsme uložili vedle ní, zůstávají obě\./);
  });

  it('deletes and sends nothing when the backup is gone from Drive, until asked for a new one', async () => {
    vi.mocked(backUp).mockResolvedValueOnce({ status: 'gone' });
    await open(fakeAccount().account);
    expect(text()).toContain('Záloha na Disku už není: je v koši nebo smazaná. Nic jsme neodeslali ani nesmazali.');
    await press('send-again');
    await settle();
    expect(options().startAgain).toBe(true);
  });

  it('takes along what the button that opened it has allowed', async () => {
    await open(fakeAccount().account, { allow: { allowExposed: true } });
    expect(options().allowExposed).toBe(true);
  });

  it.each([
    [{ status: 'full', freeBytes: 400 * 1024 ** 2, neededBytes: 64 * 1024 ** 2 }, 'Na Disku je volných 400 MB. Po záloze (64 MB) by nezbylo aspoň 500 MB'],
    [{ status: 'failed', kind: 'offline', reason: 'network' }, 'Záloha se nepodařila, připojení se neobnovilo. Co bylo na Disku dřív, tam zůstává.'],
    [{ status: 'failed', kind: 'busy', reason: 'rateLimitExceeded' }, 'Google teď zálohu nepřijímá. Zkuste to prosím za chvíli.'],
    [{ status: 'failed', kind: 'full', reason: 'storageQuotaExceeded' }, 'Disk je plný, záloha se nevešla.'],
    [{ status: 'failed', kind: 'bad-answer', reason: 'size-after-upload' }, 'Záloha se nepodařila. Co bylo na Disku dřív, tam zůstává.'],
    [{ status: 'not-saved', result: { status: 'nothing-to-save' } }, ''],
  ] as Array<[BackUpResult, string]>)('says what happened for %j, without the internal reason, and can try again', async (result, words) => {
    vi.mocked(backUp).mockResolvedValueOnce(result);
    await open(fakeAccount().account);
    expect(text()).toContain(words);
    for (const internal of ['rateLimitExceeded', 'storageQuotaExceeded', 'size-after-upload', 'network']) expect(text()).not.toContain(internal);
    await press('retry');
    await settle();
    expect(text()).toContain('Zazálohováno.');
  });

  it('says so when another tab is just backing the same competition up', async () => {
    vi.stubGlobal('navigator', { ...navigator, locks: { request: async (_name: string, _options: object, run: (lock: null) => unknown) => run(null) } });
    await open(fakeAccount().account);
    expect(text()).toContain('Tuto soutěž právě zálohuje jiná karta.');
    expect(backUp).not.toHaveBeenCalled();
  });

  it('asks to sign in first, shows the wait, and goes on by itself', async () => {
    const { account, answer } = fakeAccount({ status: 'signed-out' });
    await open(account);
    expect(text()).toContain('K záloze se přihlaste účtem Google.');
    expect(text()).toContain('Nikdo jiný k souboru nemá přístup a my ho nevidíme. Obsahuje i řešení.');
    expect(backUp).not.toHaveBeenCalled();
    await press('google-sign-in');
    expect(text()).toContain('Přihlašování… Pokračujte v okně Googlu.');
    expect(button('google-sign-in')).toBeNull();
    await answer({ status: 'denied' });
    expect(text()).toContain('Bez povolení pro Disk Google zálohovat nejde.');
    await press('google-sign-in');
    await answer({ status: 'signed-in', about: ABOUT });
    await settle();
    expect(text()).toContain('Zazálohováno.');
  });

  it('lets the user stop waiting for Google’s window without closing the dialog', async () => {
    const { account } = fakeAccount({ status: 'signed-out' });
    await open(account);
    await press('google-sign-in');
    await press('cancel');
    await settle();
    expect(account.cancelSignIn).toHaveBeenCalledOnce();
    expect(calls).toEqual([]);
    expect(button('google-sign-in')).not.toBeNull();
  });

  it('asks to sign in again when the permission ended on the way', async () => {
    vi.mocked(backUp).mockResolvedValueOnce({ status: 'failed', kind: 'sign-in', reason: 'authError' });
    const { account, show: setState, answer } = fakeAccount();
    await open(account);
    await act(async () => setState({ status: 'signed-out' }));
    expect(text()).toContain('Přihlášení vypršelo. Přihlaste se prosím znovu');
    await press('google-sign-in');
    await answer({ status: 'signed-in', about: ABOUT });
    await settle();
    expect(text()).toContain('Zazálohováno.');
  });

  it('speaks English when asked to', async () => {
    await open(fakeAccount().account, { locale: 'en' });
    expect(text()).toContain('Backed up. File on Drive: AirQ záloha K7M2.zip');
  });
});

describe('opening from Drive', () => {
  const open = async (more: Partial<Parameters<typeof OpenFromDriveDialog>[0]> = {}) => {
    await show(
      <OpenFromDriveDialog
        locale="cz" account={fakeAccount().account} isDesktop={false}
        onPicked={(file, entry) => calls.push(`picked ${file.name} ${file.content.size} ${entry.code}`)} onClose={() => calls.push('closed')} {...more}
      />,
    );
    await settle();
  };

  it('shows the wait, then the backups with where and when they come from', async () => {
    const list = later<BackupEntry[]>();
    vi.mocked(listBackups).mockReturnValue(list.promise);
    await open();
    expect(document.querySelector('[role="status"]')!.textContent).toContain('Načítáme zálohy z Disku…');
    await list.end([ENTRY, { ...ENTRY, fileId: 'x'.repeat(12), code: 'ABCD', name: '', from: 'web', exposed: true }]);
    expect(text()).toContain('Jarní rally Hosín 2027');
    expect(text()).toContain('z Windows');
    expect(text()).toContain('64 MB');
    expect(text()).toContain('AirQ záloha K7M2.zip');
    expect(text()).toContain('Soutěž bez názvu');
    expect(text()).toContain('sdílená');
    expect(text()).toContain('Soutěž se otevře jako nová. Ty, které v počítači máte, zůstanou.');
  });

  it('fetches the chosen one with its progress and hands it to the ordinary opening of a file', async () => {
    const file = later<Blob>();
    vi.mocked(downloadBackup).mockReturnValue(file.promise);
    await open();
    await press('open-backup');
    await act(async () => vi.mocked(downloadBackup).mock.calls[0]![2]!.onProgress!(32 * 1024 ** 2, FILE.size));
    expect(text()).toContain('Stahujeme 32 z 64 MB');
    await file.end(new Blob(['12345']));
    expect(calls).toEqual(['picked AirQ záloha K7M2.zip 5 K7M2']);
  });

  it('goes back to the list when a download is cancelled', async () => {
    vi.mocked(downloadBackup).mockReturnValue(new Promise(() => {}));
    await open();
    await press('open-backup');
    await press('cancel');
    await settle();
    expect(vi.mocked(downloadBackup).mock.calls[0]![2]!.signal!.aborted).toBe(true);
    expect(calls).toEqual([]);
    expect(button('open-backup')).not.toBeNull();
    await press('cancel');
    expect(calls).toEqual(['closed']);
  });

  it('says so when there is no backup yet', async () => {
    vi.mocked(listBackups).mockResolvedValue([]);
    await open();
    expect(document.querySelector('[data-empty]')!.textContent).toBe('Na Disku zatím žádná záloha není.');
  });

  it('cannot open a backup saved by a newer version, and says what to do', async () => {
    vi.mocked(listBackups).mockResolvedValue([{ ...ENTRY, isNewer: true }]);
    await open();
    expect((button('open-backup') as HTMLButtonElement).disabled).toBe(true);
    expect(text()).toContain('Uložila ji novější verze aplikace. Načtěte stránku znovu, získáte novou verzi.');
    await open({ isDesktop: true });
    expect(text()).toContain('Nainstalujte prosím novou verzi aplikace.');
  });

  it('offers to try again when the list or the download fails, and asks to sign in when that is why', async () => {
    vi.mocked(listBackups).mockRejectedValueOnce(new DriveError('offline', 'network'));
    await open();
    expect(text()).toContain('Seznam záloh se nepodařilo načíst.');
    vi.mocked(downloadBackup).mockRejectedValueOnce(new DriveError('gone', 'notFound'));
    await press('retry');
    await settle();
    await press('open-backup');
    await settle();
    expect(text()).toContain('Zálohu se nepodařilo stáhnout. Zkuste to prosím znovu.');
    expect(text()).not.toContain('notFound');
    await press('retry');
    await settle();
    expect(calls).toHaveLength(1);

    vi.mocked(listBackups).mockRejectedValueOnce(new DriveError('sign-in', 'authError'));
    await show(null);
    await open();
    expect(text()).toContain('Přihlášení vypršelo. Zavřete okno a přihlaste se prosím znovu.');
    expect(button('retry')).toBeNull();
  });

  it('fetches the newer version at once when asked for that one', async () => {
    await open({ only: FILE.id });
    expect(calls).toEqual(['picked AirQ záloha K7M2.zip 3 K7M2']);
  });
});

describe('signing out', () => {
  const COMPETITIONS = [{ id: 'comp-1', name: 'Jarní rally Hosín 2027' }, { id: 'comp-2', name: 'Memoriál 2026' }, { id: 'comp-3', name: 'Jen tady' }];
  const open = async (account: DriveAccount, onDelete = async (id: string) => { calls.push(`deleted ${id}`); }) => {
    await show(
      <SignOutDialog
        locale="cz" storage={storage} account={account} competitions={COMPETITIONS} onDelete={onDelete}
        onDone={(deleted) => calls.push(`done ${deleted}`)} onClose={() => calls.push('closed')}
      />,
    );
    await settle();
  };
  beforeEach(() => {
    // comp-1 is safely backed up, comp-2 has changed since, comp-3 was never backed up.
    vi.mocked(loadRecord).mockImplementation(async (_storage, id) => (id === 'comp-3' ? null : RECORD));
    vi.mocked(isSafelyBackedUp).mockImplementation(async (_storage, _send, _account, id) => id === 'comp-1');
  });

  it('offers only what Drive confirms, and names what it does not offer', async () => {
    const { account } = fakeAccount();
    await open(account);
    expect(text()).toContain(ABOUT.email);
    expect(text()).toContain('Smazat z tohoto počítače soutěže, které jsou zálohované?');
    expect([...document.querySelectorAll('[data-offered]')].map((one) => one.textContent)).toEqual(['Jarní rally Hosín 2027']);
    expect(text()).toContain('Tyto soutěže nenabízíme, protože se od zálohy změnily nebo zálohu nešlo ověřit:');
    expect(document.querySelector('[role="alert"]')!.textContent).toContain('Memoriál 2026');
    expect(text()).not.toContain('Jen tady');
    expect(text()).toContain('PDF a soubory uložené jinam zůstávají. Na cizím počítači se odhlaste i z Googlu.');
    expect(account.signOut).not.toHaveBeenCalled();
  });

  it('just signs out when asked to, and deletes nothing', async () => {
    const { account } = fakeAccount();
    await open(account);
    await press('sign-out-only');
    await settle();
    expect(account.signOut).toHaveBeenCalledOnce();
    expect(calls).toEqual(['done false']);
  });

  it('asks Drive once more right before it deletes, then signs out', async () => {
    const { account } = fakeAccount();
    await open(account);
    vi.mocked(isSafelyBackedUp).mockClear();
    await press('sign-out-delete');
    await settle();
    expect(vi.mocked(isSafelyBackedUp).mock.calls.map((call) => call[3])).toEqual(['comp-1']);
    expect(calls).toEqual(['deleted comp-1', 'done true']);
    expect(account.signOut).toHaveBeenCalledOnce();
  });

  it('deletes nothing that is unticked, or that Drive no longer confirms', async () => {
    const { account } = fakeAccount();
    await open(account);
    await act(async () => document.querySelector<HTMLInputElement>('[data-offered] input')!.click());
    expect((button('sign-out-delete') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => document.querySelector<HTMLInputElement>('[data-offered] input')!.click());
    vi.mocked(isSafelyBackedUp).mockResolvedValue(false);
    await press('sign-out-delete');
    await settle();
    expect(calls).toEqual([]);
    expect(text()).toContain('Některé soutěže se nepodařilo smazat a zůstaly v počítači. Odhlásili jsme vás.');
    expect(account.signOut).toHaveBeenCalledOnce();
    await press('cancel');
    expect(calls).toEqual(['done false']);
  });

  it('says so when deleting fails, and is signed out all the same', async () => {
    const { account } = fakeAccount();
    await open(account, async () => { throw new Error('in use'); });
    await press('sign-out-delete');
    await settle();
    expect(text()).toContain('Některé soutěže se nepodařilo smazat');
    expect(text()).not.toContain('in use');
    expect(account.signOut).toHaveBeenCalledOnce();
  });

  it('asks nothing when no competition was ever backed up to this account', async () => {
    vi.mocked(loadRecord).mockResolvedValue({ ...RECORD, account: 'somebody-else' });
    const { account } = fakeAccount();
    await open(account);
    expect(account.signOut).toHaveBeenCalledOnce();
    expect(calls).toEqual(['done false']);
  });

  it('says that nothing can be deleted safely when no backup is confirmed', async () => {
    vi.mocked(isSafelyBackedUp).mockResolvedValue(false);
    await open(fakeAccount().account);
    expect(text()).toContain('Teď nejde bezpečně smazat žádnou soutěž');
    expect(button('sign-out-delete')).toBeNull();
    expect(button('sign-out-only')).not.toBeNull();
  });
});

describe('disconnecting', () => {
  const open = (account: DriveAccount) => show(<DisconnectDialog locale="cz" account={account} onClose={() => calls.push('closed')} />);

  it('asks first, in the words of the design', async () => {
    const { account } = fakeAccount();
    await open(account);
    expect(text()).toContain('Odpojit všechny počítače?');
    expect(text()).toContain('Zálohy na Disku zůstanou, ale aplikace je už nemusí vidět. Otevřete je jako soubor.');
    await press('cancel');
    expect(account.disconnect).not.toHaveBeenCalled();
    expect(calls).toEqual(['closed']);
  });

  it('shows the wait and closes when Google has confirmed', async () => {
    const { account } = fakeAccount();
    const confirmed = later<boolean>();
    vi.mocked(account.disconnect).mockReturnValue(confirmed.promise);
    await open(account);
    await press('confirm-disconnect');
    expect(text()).toContain('Odpojujeme…');
    expect((button('cancel') as HTMLButtonElement).disabled).toBe(true);
    await confirmed.end(true);
    expect(calls).toEqual(['closed']);
  });

  it('says what to do when Google did not confirm', async () => {
    const { account } = fakeAccount();
    vi.mocked(account.disconnect).mockResolvedValue(false);
    await open(account);
    await press('confirm-disconnect');
    await settle();
    expect(text()).toContain('Google odpojení nepotvrdil. Na tomto počítači jste odhlášeni; povolení zrušíte také v nastavení svého účtu Google.');
  });
});
