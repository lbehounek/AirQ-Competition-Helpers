/**
 * "2026-12-31-14-05-09" for a file name, by the clock of the user. It used to be UTC, so a
 * PDF made at one in the morning carried the date of yesterday (2026-12-31).
 */
export function fileTimestamp(date: Date): string {
  const two = (n: number) => String(n).padStart(2, '0');
  return [
    date.getFullYear(), two(date.getMonth() + 1), two(date.getDate()),
    two(date.getHours()), two(date.getMinutes()), two(date.getSeconds()),
  ].join('-');
}
