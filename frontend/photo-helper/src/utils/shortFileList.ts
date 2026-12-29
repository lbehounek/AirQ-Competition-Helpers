/** File names a message lists at most, so that it cannot push the sheets off the screen. */
export const LISTED_FILES = 8;

/** Names for a sentence: the first few and `more(n)` for the rest. */
export function shortFileList(names: readonly string[], more: (count: number) => string): string {
  const rest = names.length - LISTED_FILES;
  return names.slice(0, LISTED_FILES).join(', ') + (rest > 0 ? ` ${more(rest)}` : '');
}
