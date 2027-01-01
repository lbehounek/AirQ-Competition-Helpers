/** Every app says everything in both languages, with the same values filled in. */
import { describe, expect, it } from 'vitest';
import { locales as landing } from '../../landing/src/locales';
import { locales as mapCorridors } from '../../map-corridors/src/locales';
import { locales as photoHelper } from '../../photo-helper/src/locales';

/** All texts by their dotted keys. */
const texts = (level: object, prefix = ''): Array<[key: string, text: unknown]> =>
  Object.entries(level).flatMap(([name, value]): Array<[string, unknown]> => (
    value && typeof value === 'object' ? texts(value, `${prefix}${name}.`) : [[prefix + name, value]]));

/** The `{{names}}` in a text, in a fixed order. */
const placeholders = (text: unknown) => [...new Set(String(text).match(/\{\{\w+\}\}/g))].sort();

/** Czech has one more form of a plural (2 to 4); its counterpart in English is `other`. */
const inEnglish = (key: string) => key.replace(/\.few$/, '.other');

describe.each([
  ['landing', landing], ['map-corridors', mapCorridors], ['photo-helper', photoHelper],
])('the texts of %s', (_app, { cz, en }) => {
  const czech = new Map(texts(cz));
  const english = new Map(texts(en));

  it('exist in both languages', () => {
    expect(czech.size).toBeGreaterThan(100);
    expect([...new Set([...czech.keys()].map(inEnglish))].sort()).toEqual([...english.keys()].sort());
    const plurals = [...czech.keys()].filter((key) => key.endsWith('.one'));
    expect(plurals.filter((key) => !czech.has(key.replace(/one$/, 'few')))).toEqual([]);
    const empty = [...czech, ...english].filter(([, text]) => typeof text !== 'string' || !text.trim());
    expect(empty).toEqual([]);
  });

  it('have the same values to fill in', () => {
    const differing = [...czech].filter(([key, text]) =>
      placeholders(text).join() !== placeholders(english.get(inEnglish(key))).join());
    expect(differing).toEqual([]);
    // `{{ name }}` or `{name}` would never be filled in.
    const mistyped = [...czech, ...english].filter(([, text]) => /[{}]/.test(String(text).replace(/\{\{\w+\}\}/g, '')));
    expect(mistyped).toEqual([]);
  });
});

it('a text for Windows only rewords one that exists', () => {
  const { desktop, ...common } = landing.cz;
  const keys = new Set(texts(common).map(([key]) => key));
  expect(texts(desktop).map(([key]) => key).filter((key) => !keys.has(key))).toEqual([]);
});
