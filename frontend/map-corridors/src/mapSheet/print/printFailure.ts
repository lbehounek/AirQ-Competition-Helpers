import { PrintContextLostError } from '../../utils/mapCapture'
import { PrintCancelledError, PrintNetworkError } from '../../utils/printWait'

/**
 * What a print that failed is to the user. `cancelled`: they gave it up themselves and need
 * no telling. `someMissing`: the base map came but for `missing` of its pictures, and they may
 * choose to print without them. `network`: nothing to print. Both prints of the app go by
 * this: before 2027-01-02 a lost network was "Zkuste to znovu" in one and the English "Map
 * style load timed out" in the other.
 */
export type PrintFailure =
  | { kind: 'cancelled' } | { kind: 'someMissing'; missing: number } | { kind: 'network' } | { kind: 'contextLost' } | { kind: 'failed' }

export function failureOf(error: unknown): PrintFailure {
  if (error instanceof PrintCancelledError) return { kind: 'cancelled' }
  if (error instanceof PrintNetworkError) return error.missing ? { kind: 'someMissing', missing: error.missing } : { kind: 'network' }
  return { kind: error instanceof PrintContextLostError ? 'contextLost' : 'failed' }
}
