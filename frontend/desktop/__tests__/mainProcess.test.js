// The real main.js over a real directory (see support/mainProcess.js).
//
// Regression suite, 2026-12-23: STO-03, SEC-01, STO-N11 and ARC-N10 (an
// unreadable index was replaced by an empty one, or by one listing only the
// sample), SEC-N05 (map keys), SEC-10 (deleting ".."), SEC-11 / UX-N13 (links).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { startMainProcess } from './support/mainProcess.js';

const { JSDOM } = createRequire(import.meta.url)('jsdom'); // as in tokenDialog.test.js

const A = 'comp-1790000000000-aaaaaa';
const B = 'comp-1795000000000-bbbbbb';

let userData;
let resourcesPath;
let root;
let indexPath;
let configPath;
let running;

const start = async (options) => (running = await startMainProcess({ userData, resourcesPath, ...options }));
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const ids = (index) => index.competitions.map((c) => c.id);

/** A competition with photos on disk. */
function putCompetition(id, name, updatedAt) {
  const dir = path.join(root, 'competitions', id);
  fs.mkdirSync(path.join(dir, 'photos'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'photos', 'p1.jpg'), 'JPEG');
  fs.writeFileSync(path.join(dir, 'session.json'), JSON.stringify({
    competition_name: name,
    updatedAt,
    sets: { set1: { photos: [{ id: 'p1' }] }, set2: { photos: [] } },
  }));
}

/** An index entry as the app writes it. */
const entry = (id, name, discipline = 'precision') => ({
  id, name, discipline, photoCount: 1, isActive: id === A,
  createdAt: '2026-11-01T08:00:00.000Z', lastModified: '2026-11-02T08:00:00.000Z',
});

beforeEach(() => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'airq-main-'));
  userData = path.join(tmp, 'user-data');
  resourcesPath = path.join(tmp, 'resources');
  root = path.join(userData, 'photo-sessions');
  indexPath = path.join(root, 'competitions-index.json');
  configPath = path.join(userData, 'config.json');
  fs.mkdirSync(root, { recursive: true });
  fs.mkdirSync(resourcesPath);
  for (const level of ['error', 'warn', 'log']) vi.spyOn(console, level).mockImplementation(() => {});
});

afterEach(async () => {
  // Waits for the background sample bootstrap, which would otherwise go on
  // working in a directory that is being removed.
  await running.invoke('storage-init');
  vi.restoreAllMocks();
  fs.rmSync(path.dirname(userData), { recursive: true, force: true });
});

describe('an unreadable list of competitions (STO-03, SEC-01)', () => {
  it('is rebuilt from the folders, the damaged file is kept, and the user is told', async () => {
    putCompetition(A, 'Plzeň', '2026-11-05T08:00:00.000Z');
    putCompetition(B, 'Brno', '2026-11-09T08:00:00.000Z');
    fs.writeFileSync(indexPath, '{"competitions":[{"id":"comp-17');
    const main = await start();

    const index = await main.invoke('competition-list');

    expect(index.competitions.map((c) => c.name)).toEqual(['Brno', 'Plzeň']);
    const { index: notice } = await main.invoke('recovery-notices-get');
    expect(notice).toMatchObject({ cause: 'damaged', competitionCount: 2 });
    expect(fs.readFileSync(path.join(root, notice.damagedCopy), 'utf8')).toBe('{"competitions":[{"id":"comp-17');
    // The menu shortcuts open what the start page shows as active.
    expect(await main.invoke('get-config', 'activeCompetitionId')).toBe(B);

    await main.invoke('recovery-notices-dismiss', 'index');
    expect(await main.invoke('recovery-notices-get')).toEqual({});
  });

  it('survives creating a competition, which used to overwrite it for good', async () => {
    putCompetition(A, 'Plzeň', '2026-11-05T08:00:00.000Z');
    fs.writeFileSync(indexPath, '');
    const main = await start();

    const created = await main.invoke('competition-create', 'Nová');

    expect(ids(readJson(indexPath)).sort()).toEqual([A, created.id].sort());
  });

  it('rejects every change and writes nothing while the file cannot be read', async () => {
    putCompetition(A, 'Plzeň', '2026-11-05T08:00:00.000Z');
    fs.mkdirSync(indexPath); // exists, but reading it fails (EISDIR)
    const before = fs.readdirSync(path.join(root, 'competitions'));
    const main = await start();

    await expect(main.invoke('competition-list')).rejects.toThrow('could not be read');
    await expect(main.invoke('competition-create', 'Nová')).rejects.toThrow('could not be read');
    await expect(main.invoke('competition-rename', A, 'Jiná')).rejects.toThrow('could not be read');
    await expect(main.invoke('competition-delete', A)).rejects.toThrow('could not be read');

    expect(fs.readdirSync(path.join(root, 'competitions'))).toEqual(before);
    expect(readJson(path.join(root, 'competitions', A, 'session.json')).competition_name).toBe('Plzeň');
  });

  it('still opens a competition from the start page and from the menu', async () => {
    fs.mkdirSync(indexPath);
    fs.writeFileSync(configPath, JSON.stringify({ activeCompetitionId: A }));
    const main = await start();

    await main.invoke('navigate-to-app', 'photo-helper', A);
    main.clickMenu((item) => item.accelerator === 'Alt+2');

    const opened = main.windows[0].loaded.slice(1);
    expect(opened).toHaveLength(2);
    for (const url of opened) expect(url).toMatch(new RegExp(`\\?competitionId=${A}$`));
  });

  it('does not let the bundled sample replace the list (STO-N11, ARC-N10)', async () => {
    putCompetition(A, 'Plzeň', '2026-11-05T08:00:00.000Z');
    fs.writeFileSync(indexPath, '{"compet');
    const sample = path.join(resourcesPath, 'sample-data', 'competition');
    fs.mkdirSync(sample, { recursive: true });
    fs.writeFileSync(path.join(sample, 'session.json'), '{"sets":{}}');
    const main = await start();

    // `competition-list` waits for the sample, so both are settled here.
    const index = await main.invoke('competition-list');
    expect(ids(index).sort()).toEqual([A, 'sample-plasy-blue']);
  });
});

describe('a damaged settings file (SEC-N05)', () => {
  const settings = { mapboxToken: 'pk.example', activeCompetitionId: A };

  it('keeps the map keys when another setting is changed', async () => {
    const first = await start();
    await first.invoke('set-config', 'mapboxToken', 'pk.example');
    fs.writeFileSync(configPath, '{"mapboxTok'); // power cut during a later write

    const main = await start();
    await main.invoke('competition-create', 'Nová'); // sets activeCompetitionId

    expect(await main.invoke('get-config', 'mapboxToken')).toBe('pk.example');
    expect((await main.invoke('recovery-notices-get')).config).toMatchObject({ restored: true });
  });

  it('says that the keys are gone when there is nothing to restore them from', async () => {
    fs.writeFileSync(configPath, '{"mapboxTok');
    const main = await start();
    expect(await main.invoke('get-config', 'mapboxToken')).toBeUndefined();
    const { config } = await main.invoke('recovery-notices-get');
    expect(config.restored).toBe(false);
    expect(fs.readFileSync(path.join(userData, config.damagedCopy), 'utf8')).toBe('{"mapboxTok');
  });

  it('tells the open map about a saved Mapbox token, without the token (2026-12-29)', async () => {
    const main = await start();
    const page = main.bridge();
    const told = vi.fn();
    const stop = page.onMapboxTokenSaved(told);

    await main.invoke('set-config', 'locale', 'en');
    expect(told).not.toHaveBeenCalled();
    await main.invoke('set-config', 'mapboxToken', 'pk.example');
    expect(told.mock.calls).toEqual([[]]);

    fs.rmSync(configPath);
    fs.mkdirSync(configPath); // the next save fails, so nothing has changed
    expect(await main.invoke('set-config', 'mapboxToken', 'pk.other')).toBe(false);
    stop();
    fs.rmdirSync(configPath);
    await main.invoke('set-config', 'mapboxToken', 'pk.third');
    expect(told).toHaveBeenCalledTimes(1);
  });

  it('answers false and overwrites nothing when the file cannot be read', async () => {
    fs.writeFileSync(configPath, JSON.stringify(settings));
    const main = await start();
    const readFileSync = fs.readFileSync;
    const locked = vi.spyOn(fs, 'readFileSync').mockImplementation((file, ...rest) => {
      if (file === configPath) throw Object.assign(new Error('EBUSY: locked'), { code: 'EBUSY' });
      return readFileSync(file, ...rest);
    });

    expect(await main.invoke('set-config', 'activeCompetitionId', B)).toBe(false);

    locked.mockRestore();
    expect(readJson(configPath)).toEqual(settings);
  });
});

describe('the windows for the map keys', () => {
  /** Open one from the page in the given language; returns its document. */
  async function openKeyWindow(channel, locale) {
    const main = await start();
    await main.invoke('set-menu-locale', locale);
    await main.invoke(channel);
    const html = decodeURIComponent(main.windows.at(-1).loaded[0].replace(/^data:text\/html;charset=utf-8,/, ''));
    return new JSDOM(html).window.document;
  }

  // 2026-12-29: the window said "Required for satellite imagery", in English also in
  // the Czech app, although the ESRI satellite map needs no token since that day.
  it.each([
    ['cs', /^Nepovinné\. .*mapy ESRI.* jen přidá mapy Mapbox\./i, ['Zrušit', 'Uložit']],
    ['en', /^Optional\. .*ESRI maps.* only adds the Mapbox maps\./i, ['Cancel', 'Save']],
  ])('says in the language of the app that the Mapbox token is optional (%s)', async (locale, hint, buttons) => {
    const page = await openKeyWindow('open-mapbox-settings', locale);
    expect(page.querySelector('.hint').textContent).toMatch(hint);
    expect(page.documentElement.lang).toBe(locale);
    expect(page.querySelector('.hint #link').textContent).toBe('mapbox.com');
    expect([...page.querySelectorAll('button')].map((b) => b.textContent.trim())).toEqual(buttons);
    expect(page.querySelectorAll('button svg[aria-hidden="true"]')).toHaveLength(2);
  });

  it.each([['cs', 'Mapy.cz API klíč', /^Přidá české mapy/], ['en', 'Mapy.cz API key', /^Adds the Czech maps/]])(
    'has the Mapy.com one in the same language (%s)',
    async (locale, title, hint) => {
      const page = await openKeyWindow('open-mapy-settings', locale);
      expect(page.querySelector('h3').textContent).toBe(title);
      expect(page.querySelector('.hint').textContent).toMatch(hint);
      expect(page.querySelector('.hint #link').textContent).toBe('developer.mapy.com');
    },
  );
});

describe('names and addresses from the renderer', () => {
  it('never deletes or clears the storage root (SEC-10)', async () => {
    putCompetition(A, 'Plzeň', '2026-11-05T08:00:00.000Z');
    fs.writeFileSync(indexPath, JSON.stringify({
      competitions: [entry(A, 'Plzeň'), entry('..', 'zlá'), entry('.', 'zlá 2')],
      activeCompetitionId: A,
      version: 1,
    }));
    const main = await start();
    const { rootPath, sessionsPath } = await main.invoke('storage-init');

    await main.invoke('storage-delete-session', '..');
    await main.invoke('storage-delete-session', '.');
    await main.invoke('competition-delete', '..');
    await main.invoke('competition-delete', '.');
    await expect(main.invoke('storage-clear-directory', rootPath)).rejects.toThrow();
    await expect(main.invoke('storage-clear-directory', path.join(sessionsPath, '..'))).rejects.toThrow();

    expect(fs.existsSync(path.join(root, 'competitions', A, 'photos', 'p1.jpg'))).toBe(true);
    expect(ids(readJson(indexPath))).toEqual([A]);
  });

  it.each([
    ['https://example.com/a', true],
    ['http://example.com/', true],
    ['mailto:info@example.com', true],
    ['file:///C:/Windows/System32/calc.exe', false],
    ['ms-msdt:/id', false],
    ['javascript:alert(1)', false],
    ['not an address', false],
  ])('treats %s the same way on all three routes (SEC-11, UX-N13)', async (url, allowed) => {
    const main = await start();
    expect(main.navigate(url)).toBe(true); // the window itself never leaves app:
    expect(main.windows[0].openHandler({ url })).toEqual({ action: 'deny' });
    await main.invoke('open-external', url);
    expect(main.external).toEqual(allowed ? [url, url, url] : []);
  });

  it('lets the window move within the app', async () => {
    const main = await start();
    expect(main.navigate('app://photo-helper/index.html')).toBe(false);
    expect(main.external).toEqual([]);
  });
});

describe('competitions, over the handlers', () => {
  // 2026-12-28: a second call used to be needed for the discipline.
  it('stores the discipline with the new competition and refuses an unknown one', async () => {
    const main = await start();
    const created = await main.invoke('competition-create', 'Nová', undefined, 'precision');
    expect(created.discipline).toBe('precision');
    await expect(main.invoke('competition-create', 'Jiná', undefined, 'x')).rejects.toThrow('Invalid discipline');
    expect((await main.invoke('competition-list')).competitions.map((c) => c.name)).toEqual(['Nová']);
  });

  it('founds a competition of ultralights with its class, changes the class, and opens the map with both (2027-01-02)', async () => {
    const main = await start();
    const listed = async () => (await main.invoke('competition-list')).competitions.map((c) => [c.name, c.discipline, c.ulClass]);
    const { id } = await main.invoke('competition-create', 'UL B', undefined, 'ul', 'B');
    await main.invoke('competition-create', 'Bez třídy', undefined, 'ul');
    await main.invoke('competition-create', 'Rally', undefined, 'rally', 'A');
    expect(await listed()).toEqual(expect.arrayContaining([['UL B', 'ul', 'B'], ['Bez třídy', 'ul', undefined], ['Rally', 'rally', undefined]]));
    await main.invoke('competition-set-ul-class', id, 'A');
    expect(await listed()).toContainEqual(['UL B', 'ul', 'A']);
    await expect(main.invoke('competition-set-ul-class', id, 'C')).rejects.toThrow('Invalid class');
    await expect(main.invoke('competition-create', 'Jiná', undefined, 'ul', 'C')).rejects.toThrow('Invalid class');

    await main.invoke('navigate-to-app', 'map-corridors', id);
    expect(main.windows[0].loaded.at(-1)).toContain(`competitionId=${id}&discipline=ul&ulClass=A`);
    await main.invoke('competition-set-discipline', id, 'precision');
    await main.invoke('navigate-to-app', 'map-corridors', id);
    expect(main.windows[0].loaded.at(-1)).toMatch(/discipline=precision$/);
    await main.invoke('competition-set-discipline', id, 'ul');
    expect(await listed()).toContainEqual(['UL B', 'ul', 'A']);
  });

  it('gives the start page the last change and the photos from disk (competition-library)', async () => {
    putCompetition(A, 'Plzeň', '2026-11-05T08:00:00.000Z');
    fs.mkdirSync(path.join(root, 'competitions', A, 'corridors'));
    fs.writeFileSync(path.join(root, 'competitions', A, 'corridors', 'session.json'), JSON.stringify({ updatedAt: '2026-12-01T08:00:00.000Z' }));
    const stored = JSON.stringify({ competitions: [{ ...entry(A, 'Plzeň'), photoCount: 0 }], activeCompetitionId: A, version: 1 });
    fs.writeFileSync(indexPath, stored);
    const main = await start();
    const { competitions, activeCompetitionId } = await main.invoke('competition-library');
    expect(activeCompetitionId).toBe(A);
    expect(competitions).toMatchObject([{ photoCount: 1, lastModified: '2026-12-01T08:00:00.000Z' }]);
    expect(readJson(indexPath)).toEqual(JSON.parse(stored));
  });

  // 2026-12-28: the first of the list became active, whatever the user worked on.
  // The map does not write the list, so its own file has to be asked.
  it('opens the one worked on last after the open one is deleted', async () => {
    const C = 'comp-1796000000000-cccccc';
    for (const id of [A, B, C]) putCompetition(id, id, '2026-11-02T08:00:00.000Z');
    const at = (id, lastModified) => ({ ...entry(id, id), lastModified });
    fs.writeFileSync(indexPath, JSON.stringify({
      competitions: [at(C, '2026-11-04T08:00:00.000Z'), at(A, '2026-12-05T08:00:00.000Z'), at(B, '2026-11-03T08:00:00.000Z')],
      activeCompetitionId: A,
      version: 1,
    }));
    const main = await start();
    await main.invoke('set-config', 'activeCompetitionId', A);
    // C is first and by the list also the newest of the rest, but the route of B was
    // changed after that. The damaged route of C must not get in the way.
    for (const [id, text] of [[B, JSON.stringify({ updatedAt: '2026-11-20T08:00:00.000Z' })], [C, '{"upd']]) {
      fs.mkdirSync(path.join(root, 'competitions', id, 'corridors'));
      fs.writeFileSync(path.join(root, 'competitions', id, 'corridors', 'session.json'), text);
    }
    expect(await main.invoke('competition-delete', A)).toEqual({ activeCompetitionId: B });
    expect(await main.invoke('get-config', 'activeCompetitionId')).toBe(B);
    expect(readJson(indexPath).competitions.map((c) => [c.id, c.isActive])).toEqual([[C, false], [B, true]]);
  });

  // Variants of a course (2027-01-01): the main process knows no list of files, so a new one
  // needs nothing here. This is the check that it stays so.
  it('a file of variants is written and read, keeps through a rename and goes with the competition', async () => {
    const main = await start();
    const { id } = await main.invoke('competition-create', 'Varianty');
    const { storage } = main.bridge();
    const corridors = await storage.getDirectoryHandle(path.join(root, 'competitions', id), 'corridors', true);
    const variants = { version: 1, open: 'v-1', variants: [{ id: 'v-1', name: 'A – po silnici' }] };
    await storage.writeJSON(corridors, 'variants.json', variants);
    await main.invoke('competition-rename', id, 'Jinak');
    expect(await storage.readJSONResult(corridors, 'variants.json')).toEqual({ status: 'ok', data: variants });

    const dir = path.join(root, 'competitions', id);
    expect(fs.existsSync(path.join(dir, 'corridors', 'variants.json'))).toBe(true);
    await main.invoke('competition-delete', id);
    expect(fs.existsSync(dir)).toBe(false);
  });

  it('creates, renames and deletes, in the list and on disk', async () => {
    const main = await start();
    const first = await main.invoke('competition-create', 'První');
    const second = await main.invoke('competition-create', 'Druhá', '//server/share');
    expect(second.workingDirRejected).toBe(true);

    await main.invoke('competition-rename', first.id, '  Přejmenovaná  ');
    const dir = (c) => path.join(root, 'competitions', c.id);
    expect(readJson(path.join(dir(first), 'session.json')).competition_name).toBe('Přejmenovaná');

    expect(await main.invoke('competition-delete', second.id)).toEqual({ activeCompetitionId: first.id });
    expect(fs.existsSync(dir(second))).toBe(false);
    expect(await main.invoke('get-config', 'activeCompetitionId')).toBe(first.id);
    expect((await main.invoke('competition-list')).competitions).toMatchObject([
      { id: first.id, name: 'Přejmenovaná', isActive: true },
    ]);
  });

  it('renames a competition with a damaged session without touching that file', async () => {
    const main = await start();
    const { id } = await main.invoke('competition-create', 'První');
    const session = path.join(root, 'competitions', id, 'session.json');
    fs.writeFileSync(session, '{"competition_na');
    expect(await main.invoke('competition-rename', id, 'Jiná')).toMatchObject({ name: 'Jiná' });
    expect(fs.readFileSync(session, 'utf8')).toBe('{"competition_na');
  });
});

// 2026-12-28: `app://home/` had its own rules, over a folder of source files. The
// start page is built like the two apps now, so a stale bundle must be a 404 there
// too, and nothing outside its folder may be served.
describe('files of the apps (app://)', () => {
  const APPS = { home: 'landing', 'photo-helper': 'photo-helper', 'map-corridors': 'map-corridors' };

  beforeEach(() => {
    for (const folder of Object.values(APPS)) {
      fs.mkdirSync(path.join(resourcesPath, folder, 'assets'), { recursive: true });
      fs.writeFileSync(path.join(resourcesPath, folder, 'index.html'), '');
      fs.writeFileSync(path.join(resourcesPath, folder, 'assets', 'index-a1.js'), '');
    }
    fs.writeFileSync(path.join(resourcesPath, 'secret.txt'), '');
    fs.mkdirSync(path.join(resourcesPath, 'landing-other'));
    fs.writeFileSync(path.join(resourcesPath, 'landing-other', 'index.html'), '');
  });

  it.each(Object.entries(APPS))('serves %s from its build and nothing else', async (app, folder) => {
    const main = await start();
    const index = path.join(resourcesPath, folder, 'index.html');
    const served = async (address) => {
      const response = await main.request(`app://${app}/${address}`);
      return response.status === 200 ? response.text() : response.status;
    };
    expect(await served('index.html?competitionId=comp-1')).toBe(index);
    expect(await served('')).toBe(index);
    expect(await served('some/route')).toBe(index);
    expect(await served('assets/index-a1.js')).toBe(path.join(resourcesPath, folder, 'assets', 'index-a1.js'));
    expect(await served('assets/index-old.js')).toBe(404);
    for (const outside of ['../secret.txt', '%2e%2e/secret.txt', 'assets/../../secret.txt', '../landing-other/index.html']) {
      expect(await served(outside)).toBe(index);
    }
  });

  it('sends the page rules along and knows no other app', async () => {
    const main = await start();
    const page = await main.request('app://home/index.html');
    expect(page.headers.get('Content-Security-Policy')).toContain("default-src 'self'");
    expect((await main.request('app://renderer/index.html')).status).toBe(404);
    expect((await main.request('app://constructor/index.html')).status).toBe(404);
    await expect(main.invoke('navigate-to-app', '../secret')).rejects.toThrow('Unknown app');
  });
});

// STO-10, 2026-12-29: the Photo Editor read the list and wrote the whole file back by
// itself, over whatever this process had changed in between.
describe('the list of competitions has one owner', () => {
  beforeEach(() => {
    putCompetition(A, 'Plzeň', '2026-11-05T08:00:00.000Z');
    putCompetition(B, 'Brno', '2026-11-09T08:00:00.000Z');
    fs.writeFileSync(indexPath, JSON.stringify({
      competitions: [{ ...entry(A, 'Plzeň'), workingDir: '/race' }, entry(B, 'Brno')], activeCompetitionId: A, version: 1,
    }));
  });

  it('notes a save without touching anything else, over the real bridge', async () => {
    const { competitions } = (await start()).bridge();
    await competitions.rename(A, 'Plzeň 2027');
    expect(await competitions.reportSaved(A, 7)).toBe(true);
    const [saved, other] = readJson(indexPath).competitions;
    expect(saved).toMatchObject({ name: 'Plzeň 2027', photoCount: 7, discipline: 'precision', workingDir: '/race', isActive: true });
    expect(Date.parse(saved.lastModified)).toBeGreaterThan(Date.parse('2026-12-01'));
    expect(other).toEqual(entry(B, 'Brno'));
  });

  it('ignores a competition deleted meanwhile and refuses nonsense', async () => {
    const main = await start();
    const before = readJson(indexPath);
    expect(await main.invoke('competition-report-saved', 'comp-gone', 3)).toBe(false);
    for (const count of [-1, 1.5, '3', undefined]) {
      await expect(main.invoke('competition-report-saved', A, count)).rejects.toThrow('Invalid photo count');
    }
    await expect(main.invoke('competition-report-saved', null, 3)).rejects.toThrow('Invalid competition id');
    expect(readJson(indexPath)).toEqual(before);
  });

  it('lets a page read the file but not write it', async () => {
    const main = await start();
    const { rootPath } = await main.invoke('storage-init');
    for (const name of ['competitions-index.json', 'competitions-index.bak.json', 'Competitions-Index.json']) {
      await expect(main.invoke('storage-write-json', rootPath, name, { competitions: [] })).rejects.toThrow('main process only');
    }
    expect((await main.invoke('storage-read-json', rootPath, 'competitions-index.json')).competitions).toHaveLength(2);
    // Any other file is written as before, whatever folder it is in.
    await main.invoke('storage-write-json', path.join(rootPath, 'competitions', A), 'map-picks.json', { picks: [] });
    expect(readJson(path.join(root, 'competitions', A, 'map-picks.json'))).toEqual({ picks: [] });
  });
});

// STO-11, 2026-12-29: two running copies wrote over each other's work.
describe('the app started a second time', () => {
  it('ends at once: no window, no work on the files', async () => {
    const main = await start({ alreadyRunning: true });
    expect(main.calls).toEqual(['quit']);
    expect(main.windows).toHaveLength(0);
  });

  it('brings the window of the running one to the front', async () => {
    const main = await start();
    const [window] = main.windows;
    window.minimized = true;
    main.emit('second-instance');
    expect(main.calls).toEqual(['restore', 'focus']);
    // One that is still loading is left alone; an empty white window helps nobody.
    window.visible = false;
    main.emit('second-instance');
    expect(main.calls).toEqual(['restore', 'focus']);
    expect(main.windows).toHaveLength(1);
  });

  it('gets a window also when the running one has none, and a new copy may start while it ends', async () => {
    const main = await start();
    main.windows[0].close();
    main.emit('second-instance');
    expect(main.windows).toHaveLength(2);
    main.emit('will-quit');
    expect(main.calls).toEqual(['release']);
  });
});

describe('requests for map tiles (2026-12-30)', () => {
  it('name the app to Mapy.com only, in one header', async () => {
    const main = await start();
    const sent = { 'user-agent': 'Mozilla/5.0 Electron/1', Accept: 'image/png' };
    expect(await main.sentHeaders('https://api.mapy.com/v1/maptiles/basic/256/1/1/1', sent))
      .toEqual({ Accept: 'image/png', 'User-Agent': 'AirQ-Competition-Helpers' });
    expect(await main.sentHeaders('https://server.arcgisonline.com/x', sent)).toBe(sent);
  });
});
