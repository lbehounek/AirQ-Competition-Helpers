/** Names on Drive. None of them says anything about a competition. */

/** Without 0/O, 1/I/L: the code is read from a screen and matched by eye. */
const CODE_LETTERS = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

/** Four random characters, `K7M2`. Not a secret, only a label. */
export function newCode(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  return [...random(4)].map((byte) => CODE_LETTERS[byte % CODE_LETTERS.length]).join('');
}

/** A random text that tells one upload from every other. */
export const newRun = (): string => [...crypto.getRandomValues(new Uint8Array(12))].map((byte) => byte.toString(16).padStart(2, '0')).join('');

export const isCode = (value: unknown): value is string => typeof value === 'string' && /^[A-Z2-9]{4}$/.test(value);

/**
 * The name of a backup in Drive: `AirQ záloha K7M2.zip`. The same in every language, so
 * that a file does not change its name with the computer it is sent from. No name of a
 * competition, place or date: the name of a file is the first thing that gets out.
 */
export const backupFileName = (code: string): string => `AirQ záloha ${code}.zip`;

/** The folder the backups lie in, in the root of the user's Drive. */
export const BACKUP_FOLDER_NAME = 'AirQ zálohy';

/** A private field may take 124 bytes with its key, in UTF-8. */
const PROPERTY_BYTES = 124;

/** `value` cut so that it fits a private field called `key`, never in the middle of a character. */
export function fitProperty(key: string, value: string): string {
  const encoder = new TextEncoder();
  let room = PROPERTY_BYTES - encoder.encode(key).length;
  let result = '';
  for (const character of value) {
    room -= encoder.encode(character).length;
    if (room < 0) break;
    result += character;
  }
  return result.trim();
}

/** Where a person finds a backup or the folder in Drive. Made here, never taken from an answer. */
export const driveAddress = (file: { id: string; isFolder: boolean }): string =>
  file.isFolder ? `https://drive.google.com/drive/folders/${encodeURIComponent(file.id)}` : `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`;
