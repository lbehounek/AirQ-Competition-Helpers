import { useCallback, useState } from 'react';
import type { RefusedFile } from '../photoImport/checkPhotoFiles';
import { isWorthTelling, mergeReports, refusedOnly, type ImportReport } from '../photoImport/importReport';
import type { AddPhotosResult } from '../types/api';
import { reportPhotosAdded } from '../usageReports';

/** One import: how the files are added, and what is known about it beforehand. */
export interface ImportRun {
  add: () => Promise<AddPhotosResult>;
  /** Files turned down before `add`, see `OnPhotoFiles`. */
  refused?: RefusedFile[];
  source: Parameters<typeof reportPhotosAdded>[0];
  /** Where the user put the files; null for a drop beside every target. */
  aimedAt: 'sheet' | 'tray' | null;
}

/**
 * Runs the imports of the editor and keeps the one message about them. It stays until
 * it is closed, and what comes in meanwhile is added to it: whoever drops the next
 * batch must not lose the names refused in the previous one.
 */
export function useImportMessage() {
  const [report, setReport] = useState<ImportReport | null>(null);
  const close = useCallback(() => setReport(null), []);

  const runImport = useCallback(async ({ add, refused = [], source, aimedAt }: ImportRun): Promise<void> => {
    const result = await add();
    if (result.kind === 'ok') {
      reportPhotosAdded(source, result.onSheet, 'set');
      reportPhotosAdded(source, result.inTray, 'tray');
    }
    // An import that failed as a whole has its own alert; refused files still belong here.
    const report = mergeReports(refusedOnly(refused), result.kind === 'ok' ? result : refusedOnly([]));
    setReport((shown) => {
      // While the message is up every import counts into it, or its numbers would be wrong.
      if (shown) return mergeReports(shown, report);
      return isWorthTelling(report, aimedAt) ? report : null;
    });
  }, []);

  return { report, close, runImport };
}
