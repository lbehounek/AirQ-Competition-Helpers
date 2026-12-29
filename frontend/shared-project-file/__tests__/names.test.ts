import { MAX_NAME_LENGTH } from '@airq/competitions';
import { describe, expect, it } from 'vitest';
import { fileNameBeside, projectFileName, uniqueName } from '../src/names';

describe('name in the list', () => {
  it.each([
    ['Závod', [], 'Závod'],
    ['  Závod  ', ['Jiný'], 'Závod'],
    ['Závod', ['Závod'], 'Závod (2)'],
    ['ZÁVOD', ['závod'], 'ZÁVOD (2)'],
    ['Závod', ['Závod', 'Závod (2)'], 'Závod (3)'],
    ['Závod (2)', ['Závod (2)'], 'Závod (3)'],
    ['Závod (2)', ['Závod'], 'Závod (2)'],
    ['(2)', ['(2)'], '(2) (2)'],
    ['', [], 'Soutěž'],
    ['   ', ['Soutěž'], 'Soutěž (2)'],
    // The same letters typed on a Mac, as a letter and an accent.
    ['Za\u0301vod', ['Závod'], 'Za\u0301vod (2)'],
  ])('%j next to %j', (name, taken, expected) => {
    expect(uniqueName(name, taken, 'Soutěž')).toBe(expected);
  });

  it('never exceeds the longest name, nor cuts a character in half', () => {
    const long = 'x'.repeat(59) + '\u{1F6E9}'.repeat(5);
    expect(uniqueName(long, [], 'S')).toBe('x'.repeat(59));
    const second = uniqueName(long, ['x'.repeat(59)], 'S');
    expect(second).toBe(`${'x'.repeat(56)} (2)`);
    expect(second.length).toBe(MAX_NAME_LENGTH);
  });
});

describe('name of the file', () => {
  const day = new Date(2026, 5, 1, 23, 59);
  // Review of 2026-12-29: saving the current competition before opening its older backup
  // offered the name of that backup, and the browser emptied it.
  it.each([
    ['Závod 2026-06-01.zip', 'Závod 2026-06-01.zip', 'Závod 2026-06-01 23-59.zip'],
    ['Závod 2026-06-01.zip', 'jiný.zip', 'Závod 2026-06-01 23-59.zip'],
    ['Závod 2026-06-01.zip', 'ZÁVOD 2026-06-01 23-59.ZIP', 'Závod 2026-06-01 23-59 (2).zip'],
    ['Závod 2026-06-01.zip', 'Za\u0301vod 2026-06-01 23-59.zip', 'Závod 2026-06-01 23-59 (2).zip'],
  ])('%j beside the opened %j', (name, opened, expected) => {
    expect(fileNameBeside(name, opened, day)).toBe(expected);
  });
  it.each([
    ['Přesné létání', 'Přesné létání 2026-06-01.zip'],
    ['Rallye 1/2 "finále"', 'Rallye 1-2 -finále 2026-06-01.zip'],
    ['a\\b:c*d?e<f>g|h\u0000i', 'a-b-c-d-e-f-g-h-i 2026-06-01.zip'],
    ['../../etc', 'etc 2026-06-01.zip'],
    ['CON', '_CON 2026-06-01.zip'],
    ['com1.txt', '_com1.txt 2026-06-01.zip'],
    ['...', '2026-06-01.zip'],
  ])('%j', (name, expected) => {
    expect(projectFileName(name, day)).toBe(expected);
  });
});
