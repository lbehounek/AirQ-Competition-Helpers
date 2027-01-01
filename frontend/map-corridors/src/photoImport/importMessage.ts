// The message after a photo import: how many photos came in, and every file that did
// not, by name and reason. The wording follows the editor's message
// (photo-helper/src/components/PhotoImportMessage.tsx), so that the same photo is
// refused with the same words in both apps.
import type { ShellLocale } from '@airq/shared-shell/texts'
import type { AppMessage } from '../components/MessageSnackbar'
import { countedText } from '../utils/wording'
import type { ChunkedImportResult } from './importPhotosInChunks'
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

/**
 * Where the new photos are: "5 fotek na mapě, 2 bez GPS". Only how many had come in did not
 * say that some of them still wait for their place (2026-12-31).
 */
function whereTheyAre(photos: ChunkedImportResult['ok'], t: Translate, locale: ShellLocale): string {
  const placed = photos.filter(({ exif }) => exif.capturedAt).length, others = photos.length - placed
  if (placed === 0) return countedText(t, locale, 'photo.import.noGps', others)
  return countedText(t, locale, 'photo.import.onMap', placed) + (others > 0 ? t('photo.import.andNoGps', { count: others }) : '')
}

/** The message after a whole batch. `total` is the number of files the user gave. */
export function importMessage(result: ChunkedImportResult, total: number, t: Translate, locale: ShellLocale): AppMessage {
  const dupCount = result.duplicates?.length ?? 0
  const dupSuffix = dupCount > 0 ? ` ${t('photo.import.duplicatesSkipped', { count: dupCount })}` : ''
  if (result.notSaved > 0) {
    // These photos are on the map, but only in memory. Success would be a lie
    // the user finds out about after a reload (PAR-MC-N11, UX-N04).
    const failText = result.failed.length > 0 ? ` ${describeFailures(result.failed, t)}` : ''
    return { severity: 'error', text: t('photo.import.notSaved', { count: result.notSaved }) + failText + dupSuffix }
  }
  if (result.ok.length === 0 && result.failed.length === 0 && dupCount > 0) {
    // Every selected file was already imported — nothing new, nothing failed.
    return { severity: 'info', text: t('photo.import.allDuplicates', { count: dupCount }) }
  }
  if (result.failed.length === 0) {
    return {
      severity: 'success',
      text: whereTheyAre(result.ok, t, locale) + dupSuffix,
    }
  }
  if (result.ok.length === 0) {
    // Nothing imported — failures (and possibly some skipped duplicates).
    return { severity: 'error', text: describeFailures(result.failed, t) + dupSuffix }
  }
  return {
    severity: 'warning',
    text: `${t('photo.import.partial', { ok: result.ok.length, total })} `
      + describeFailures(result.failed, t) + dupSuffix,
    // Names to act on; they must not go away before they are read.
    sticky: true,
  }
}
