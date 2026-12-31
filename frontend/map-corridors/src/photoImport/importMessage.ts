// The message after a photo import: how many photos came in, and every file that did
// not, by name and reason. The wording follows the editor's message
// (photo-helper/src/components/PhotoImportMessage.tsx), so that the same photo is
// refused with the same words in both apps.
import type { ImportFailure, ImportFailureReason } from './types'

type Translate = (key: string, params?: Record<string, string | number>) => string

/** Names listed for one reason; the rest is a count. */
const NAMES_PER_REASON = 5

/** The order of the reasons. A record, so that a new reason cannot be forgotten here. */
const REASON_ORDER: Record<ImportFailureReason, number> = {
  heic: 0, storage: 1, read: 2, unsupported: 3, corrupt: 4,
}

/**
 * Every failed file, by reason. The message used to name only one reason, and files of
 * an unsupported type were counted as damaged ones: "0 photos are damaged" (LMC-17,
 * 2026-12-29).
 */
export function describeFailures(failed: readonly ImportFailure[], t: Translate): string {
  const reasons = [...new Set(failed.map((f) => f.reason))].sort((a, b) => REASON_ORDER[a] - REASON_ORDER[b])
  const parts = reasons.map((reason) => {
    const names = failed.filter((f) => f.reason === reason).map((f) => f.filename)
    // "and 1 more" would take as much room as the name itself.
    const shown = names.length === NAMES_PER_REASON + 1 ? names : names.slice(0, NAMES_PER_REASON)
    const more = names.length - shown.length
    return `${t(`photo.import.reason.${reason}`)} ${shown.join(', ')}`
      + (more > 0 ? ` ${t('photo.import.more', { count: more })}` : '') + '.'
      + (reason === 'heic' ? ` ${t('photo.import.heicHint')}` : '')
  })
  return [t('photo.import.notAdded', { count: failed.length }), ...parts].join(' ')
}
