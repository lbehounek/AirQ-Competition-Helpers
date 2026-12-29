// The rules both apps take photos by (LPH-12, UX-03, LMC-17, 2026-12-29).
import { describe, expect, it } from 'vitest';
import { claimsToBeHeic, claimsToBePhoto, sniffPhotoFormat } from '../src/photoFileRules';

const bytes = (text: string) => Uint8Array.from(text, (c) => c.charCodeAt(0));

describe('sniffPhotoFormat', () => {
  it.each([
    ['a JPG', '\xff\xd8\xff\xe0 JFIF', 'jpeg'],
    ['a PNG', '\x89PNG\r\n\x1a\n1234', 'png'],
    ['an iPhone photo', '\0\0\0\x18ftypheic', 'heic'],
    ['a HEIC burst', '\0\0\0\x18ftyphevc', 'heic'],
    ['AVIF, which a browser can show', '\0\0\0\x18ftypavif', null],
    ['the generic brand', '\0\0\0\x18ftypmif1', null],
    ['a video', '\0\0\0\x18ftypisom', null],
    ['a cut PNG signature', '\x89PNG', null],
    ['text', 'hello world!', null],
    ['nothing', '', null],
  ])('%s', (_what, head, expected) => {
    expect(sniffPhotoFormat(bytes(head))).toBe(expected);
  });
});

it('the name or any spelling of the type can say it is a photo', () => {
  for (const [name, type] of [['a.JPG', ''], ['a.jpeg', ''], ['a.png', ''], ['a', 'image/jpeg'], ['a', 'image/jpg'],
    ['a', 'image/pjpeg'], ['a', 'image/x-png']]) expect(claimsToBePhoto({ name, type }), name + type).toBe(true);
  for (const [name, type] of [['a.gif', 'image/gif'], ['jpg', ''], ['a.jpg.txt', 'text/plain'], ['a.heic', 'image/heic']]) {
    expect(claimsToBePhoto({ name, type }), name + type).toBe(false);
  }
  expect(claimsToBeHeic({ name: 'IMG_1.HEIC', type: '' })).toBe(true);
  expect(claimsToBeHeic({ name: 'x', type: 'image/heif' })).toBe(true);
  expect(claimsToBeHeic({ name: 'a.jpg', type: 'image/jpeg' })).toBe(false);
});
