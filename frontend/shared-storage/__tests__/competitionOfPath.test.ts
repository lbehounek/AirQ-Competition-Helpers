import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { competitionOfPath } from '../src/competitionFolder';

/**
 * 2027-01-01: the Windows app gives paths with backslashes, where no competition was found. The
 * map then could not tell whether a photo is in the editor and kept its file. Never released.
 */
describe('the competition of a path', () => {
  it.each([
    ['the web', '/competitions/comp-1/corridors'],
    ['an old session of the web', '/sessions/comp-1'],
    ['the app on Linux', path.posix.join('/home/u/.config/app/photo-sessions', 'competitions', 'comp-1', 'photos')],
    ['the app on Windows', path.win32.join('C:\\Users\\u\\AppData\\Roaming\\app\\photo-sessions', 'competitions', 'comp-1', 'photos')],
    ['the competition itself on Windows', path.win32.join('C:\\data', 'sessions', 'comp-1')],
    ['a Windows account with the name of such a folder', path.win32.join('C:\\Users\\competitions\\AppData\\photo-sessions', 'competitions', 'comp-1')],
  ])('is found in %s', (_where, folder) => {
    expect(competitionOfPath(folder)).toBe('comp-1');
  });
  it.each(['/', '/competitions', '/competitions-index.json', 'C:\\data\\photo-sessions', 'C:\\data\\photo-sessions\\competitions'])('is none in %s', (folder) => {
    expect(competitionOfPath(folder)).toBeNull();
  });
});
