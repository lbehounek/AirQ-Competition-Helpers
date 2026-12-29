/**
 * What the message after an import says: how many photos went where, and which files
 * were not added and why. Pure, so that the counting is tested without a screen.
 */
import type { AddPhotosResult } from '../types/api';
import type { RefusalReason, RefusedFile } from './checkPhotoFiles';

export type ImportReport = Omit<Extract<AddPhotosResult, { kind: 'ok' }>, 'kind'>;

/** Names listed for one reason; the rest is a count. Enough to recognise the batch. */
export const NAMES_PER_REASON = 5;

/** The order of the reasons in the message: what the user can fix comes first. */
const REASONS: readonly (RefusalReason | 'duplicate')[] = [
  'heic', 'too-large', 'too-many', 'unsupported', 'damaged', 'empty', 'unreadable', 'duplicate',
];

export interface NotAddedGroup {
  reason: RefusalReason | 'duplicate';
  count: number;
  /** The names shown, about `NAMES_PER_REASON` of them. */
  names: string[];
  /** How many more there are. */
  more: number;
}

/** A report of nothing but refused files, e.g. those the Windows app turned down itself. */
export const refusedOnly = (refused: RefusedFile[]): ImportReport =>
  ({ onSheet: 0, inTray: 0, duplicates: [], refused });

/** Both reports in one: a second import must not wipe what was not read yet. */
export function mergeReports(a: ImportReport, b: ImportReport): ImportReport {
  return {
    onSheet: a.onSheet + b.onSheet,
    inTray: a.inTray + b.inTray,
    duplicates: [...a.duplicates, ...b.duplicates],
    refused: [...a.refused, ...b.refused],
  };
}

/** Files that were not added, by reason. Every one of them is in some `count`. */
export function groupNotAdded({ refused, duplicates }: ImportReport): NotAddedGroup[] {
  const all = [...refused, ...duplicates.map((name) => ({ name, reason: 'duplicate' as const }))];
  return REASONS.flatMap((reason) => {
    const names = all.filter((file) => file.reason === reason).map((file) => file.name);
    if (names.length === 0) return [];
    // "and 1 more" would take as much room as the name itself.
    const shown = names.length === NAMES_PER_REASON + 1 ? names.length : NAMES_PER_REASON;
    return [{ reason, count: names.length, names: names.slice(0, shown), more: Math.max(0, names.length - shown) }];
  });
}

/**
 * Whether the user has to be told. An import that went exactly where it was aimed is
 * visible on the screen, and a message after each would teach people to close it
 * unread. `aimedAt` is null for a drop beside every target: there the place is news.
 */
export function isWorthTelling(report: ImportReport, aimedAt: 'sheet' | 'tray' | null): boolean {
  if (report.refused.length > 0 || report.duplicates.length > 0) return true;
  if (aimedAt === null) return report.onSheet + report.inTray > 0;
  return aimedAt === 'sheet' && report.inTray > 0;
}
