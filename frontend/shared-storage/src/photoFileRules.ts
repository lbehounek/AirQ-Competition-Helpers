// Which files the two apps take as photos. One set of rules, so that a photo the
// map accepts is not refused by the editor and the other way round.
//
// WHY the content decides and not the name or the type: the type comes from the
// system the file was dragged from. It can be missing (network shares, files
// without an extension) or nonstandard (`image/pjpeg`, `image/jpg`), and an iPhone
// photo can carry HEIC data under a `.jpg` name. The first bytes do not lie.

/** Largest photo the editor takes, in bytes. `desktop/lib/photoFiles.js` has the same number. */
export const MAX_PHOTO_BYTES = 20 * 1024 * 1024;

/** How many bytes `sniffPhotoFormat` needs. */
export const PHOTO_HEAD_BYTES = 12;

/** Value for `accept` of a file input. Without HEIC on purpose: an iPhone then hands over a JPG. */
export const PHOTO_INPUT_ACCEPT = 'image/jpeg,image/png,.jpg,.jpeg,.png';

export type PhotoFormat = 'jpeg' | 'png' | 'heic';

/**
 * Brands of Apple's HEIC and its HEVC relatives, which browsers cannot show. The
 * generic `mif1`/`msf1` are left out on purpose: files that browsers can show use
 * them too, so there the name or the decoder decides.
 */
const HEIC_BRANDS: ReadonlySet<string> = new Set(['heic', 'heix', 'heim', 'heis', 'hevc', 'hevx']);

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The format the first bytes of a file say it has, or null when they say none of ours. */
export function sniffPhotoFormat(head: Uint8Array): PhotoFormat | null {
  if (head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (PNG_SIGNATURE.every((byte, i) => head[i] === byte)) return 'png';
  // ISO media file: bytes 0-3 are a size, 4-7 say "ftyp", 8-11 are the brand.
  const text = String.fromCharCode(...head.subarray(4, PHOTO_HEAD_BYTES));
  if (text.startsWith('ftyp') && HEIC_BRANDS.has(text.slice(4).toLowerCase())) return 'heic';
  return null;
}

/** Whether the name or the type says JPG or PNG, nonstandard spellings of the type included. */
export function claimsToBePhoto(file: { name: string; type: string }): boolean {
  return /\.(jpe?g|png)$/i.test(file.name) || /^image\/(x-)?(p?jpe?g|png)$/i.test(file.type);
}

/** Whether the name or the type says HEIC/HEIF, the default format of iPhone photos. */
export function claimsToBeHeic(file: { name: string; type: string }): boolean {
  return /\.(heic|heif)$/i.test(file.name) || /^image\/hei[cf](-sequence)?$/i.test(file.type);
}
