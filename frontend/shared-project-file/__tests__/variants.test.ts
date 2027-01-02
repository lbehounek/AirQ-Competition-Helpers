import { expect, it } from 'vitest';
import { newNotes } from '../src/shapes';
import { readVariants } from '../src/variants';
import { VARIANTS, withVariants } from './support/competitions';

const read = (file: unknown) => readVariants(file, 'variants', newNotes(false)).content;

// 2027-01-02: which variant a drawing belongs to is said by the drawing on the screen, never by a stored variant.
it('a stored variant does not say that it belongs to one', () => {
  const file = structuredClone(withVariants().routes!['variants.json']) as { variants: { drawing: object }[] };
  const before = read(structuredClone(file));
  Object.assign(file.variants[0].drawing, { variant: VARIANTS[1].id });
  expect(read(file)).toEqual(before);
  expect(JSON.stringify(read(file))).not.toContain('"variant":');
});
