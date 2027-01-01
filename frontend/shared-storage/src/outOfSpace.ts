/**
 * Whether a write failed because the disk, or the share of it the browser gives us, is full.
 * From the Windows app only the text of the error arrives, without its name.
 */
export const isOutOfSpace = (error: unknown): boolean => {
  const { name, message } = (error ?? {}) as { name?: unknown; message?: unknown };
  return name === 'QuotaExceededError' || /ENOSPC|QuotaExceeded/.test(String(message ?? error));
};
