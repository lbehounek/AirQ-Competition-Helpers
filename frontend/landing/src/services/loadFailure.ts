import { CompetitionsIndexUnavailableError } from '@airq/competitions'
import { isLockBusy } from '@airq/shared-storage'

/** The browser did not open its storage. The message is that of the original error. */
export class StorageOpenError extends Error {
  override name = 'StorageOpenError'
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause })
  }
}

/** Why there is no list on the page, as far as the user can do something about it. */
export interface LoadFailure {
  /** `busy`: another tab is in the way. `refused`: the browser did not open its storage. */
  kind: 'busy' | 'refused' | 'other'
  /**
   * For support: the step that failed and the name of the error, for example
   * `write-list / TypeError`. Never a message of an error: that may name a file.
   */
  detail: string
}

/** The name of the error at the bottom of a chain of causes. */
function originalName(error: unknown): string {
  let last = error
  while (last instanceof Error && last.cause !== undefined) last = last.cause
  const name = (last as { name?: unknown } | null)?.name
  // Anything but a plain name could carry data.
  return typeof name === 'string' && /^\w{1,60}$/.test(name) ? name : 'Error'
}

/** Sort a failure of `getIndex()` for the page. Works with anything thrown. */
export function describeLoadFailure(error: unknown): LoadFailure {
  if (isLockBusy(error)) return { kind: 'busy', detail: 'lock / TimeoutError' }
  const name = originalName(error)
  if (error instanceof StorageOpenError) {
    // A full disk is the one reason that a normal window does not help with.
    return { kind: name === 'QuotaExceededError' ? 'other' : 'refused', detail: `open-storage / ${name}` }
  }
  const step = error instanceof CompetitionsIndexUnavailableError ? `${error.step}-list` : 'unknown'
  return { kind: 'other', detail: `${step} / ${name}` }
}
