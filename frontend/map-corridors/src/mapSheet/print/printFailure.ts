import { PrintContextLostError } from '../../utils/mapCapture'
import { PrintCancelledError, PrintNetworkError } from '../../utils/printWait'

/**
 * What to tell the user after a print that failed, as a key of the sheet's texts; null when
 * they gave it up themselves and need no telling. Both prints of the app say it with these
 * words: before 2027-01-02 a lost network was "Zkuste to znovu" in one and the English
 * "Map style load timed out" in the other.
 */
export function failureText(error: unknown): 'print.network' | 'print.contextLost' | 'print.failed' | null {
  if (error instanceof PrintCancelledError) return null
  if (error instanceof PrintNetworkError) return 'print.network'
  return error instanceof PrintContextLostError ? 'print.contextLost' : 'print.failed'
}
