// Path rules of app:// on real directories. The same rules behind the protocol handler
// are in mainProcess.test.js; here is what the map data of course drawing add.
import { beforeAll, describe, expect, it } from 'vitest';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const { resolveAppUrl } = createRequire(import.meta.url)('../lib/appFiles');

// 2026-12-30: a missing tile was answered with index.html and 200, so the app took a page
// for map data. It has to be a 404, from which the app knows that the file is not there.
describe.each([['packaged', false], ['development', true]])('map data of course drawing (%s)', (_name, isDev) => {
  let resourcePath, dir;
  const resolve = (address) => resolveAppUrl(`app://map-corridors/${address}`, { resourcePath, isDev });

  beforeAll(() => {
    resourcePath = fs.mkdtempSync(path.join(os.tmpdir(), 'app-files-'));
    dir = path.join(resourcePath, 'map-corridors', ...(isDev ? ['dist'] : []));
    fs.mkdirSync(path.join(dir, 'course-data', 'v1', 'road'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), '');
    fs.writeFileSync(path.join(dir, 'course-data', 'v1', 'index.json'), '');
    fs.writeFileSync(path.join(dir, 'course-data', 'v1', 'road', '75_251.bin'), '');
    fs.writeFileSync(path.join(resourcePath, 'secret.txt'), '');
  });

  it('serves a file that is there', () => {
    expect(resolve('course-data/v1/index.json')).toBe(path.join(dir, 'course-data', 'v1', 'index.json'));
    expect(resolve('course-data/v1/road/75_251.bin')).toBe(path.join(dir, 'course-data', 'v1', 'road', '75_251.bin'));
  });

  it.each(['course-data/v1/road/1_1.bin', 'course-data/v0/index.json', 'course-data/v1/road', 'course-data/v1/road/1_1.bin?x=1'])(
    'has nothing for %s', (address) => expect(resolve(address)).toBeNull());

  it('never leaves the folder of the app', () => {
    const outside = resolve('course-data/../../../secret.txt');
    expect(outside === null || outside === path.join(dir, 'index.html')).toBe(true);
  });

  it('keeps routes that only begin like the folder', () => {
    expect(resolve('course-data-help')).toBe(path.join(dir, 'index.html'));
  });
});
