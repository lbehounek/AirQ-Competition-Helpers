import { Alert, AlertTitle, Box, Snackbar, Typography } from '@mui/material';
import { useI18n } from '../contexts/I18nContext';
import { usePointWords } from '../hooks/usePointWords';
import { groupNotAdded, type ImportReport } from '../photoImport/importReport';

interface PhotoImportMessageProps {
  report: ImportReport;
  /** On a turning-point sheet the last photo prints as FP, which an overflow changes. */
  turningPoint: boolean;
  onClose: () => void;
}

/**
 * What became of the files the user added: how many are on the sheet and in
 * Candidates, and which ones were not added and why. Closes only by its button, the
 * names are gone afterwards (LPH-12, UX-03, LPH-N10, 2026-12-29).
 */
export function PhotoImportMessage({ report, turningPoint, onClose }: PhotoImportMessageProps) {
  const { t } = useI18n();
  const { names } = usePointWords();
  const { onSheet, inTray } = report;
  const notAdded = groupNotAdded(report);
  const refusedCount = notAdded.reduce((sum, group) => sum + group.count, 0);

  const places = [
    onSheet > 0 && t('importResult.onSheet', { count: onSheet }),
    inTray > 0 && t('importResult.inTray', { count: inTray }),
  ].filter(Boolean).join(', ');

  return (
    <Snackbar open anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
      <Alert
        severity={report.refused.length > 0 ? 'warning' : 'info'}
        onClose={onClose}
        closeText={t('common.close')}
        elevation={6}
        data-testid="photo-import-message"
        // A long file name has no spaces to break at; the text block must be
        // allowed to shrink, or it pushes the close button off a phone's screen.
        sx={{ width: '100%', maxWidth: 560, overflowWrap: 'anywhere', '& .MuiAlert-message': { minWidth: 0 } }}
      >
        <AlertTitle>{places || t('importResult.nothing')}</AlertTitle>
        {inTray > 0 && <Typography variant="body2">{t('importResult.trayHint')}</Typography>}
        {turningPoint && onSheet > 0 && inTray > 0 && (
          <Typography variant="body2" sx={{ mt: 0.5, fontWeight: 600 }}>{t('importResult.lastIsFp', names)}</Typography>
        )}
        {refusedCount > 0 && (
          <Box sx={{ mt: 1 }}>
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {t('importResult.notAdded', { count: refusedCount })}
            </Typography>
            <Box component="ul" sx={{ m: 0, p: 0, listStyle: 'none', maxHeight: '35vh', overflowY: 'auto' }}>
              {notAdded.map(({ reason, names, more }) => (
                <Box component="li" key={reason} sx={{ mt: 0.75 }}>
                  <strong>{t(`importResult.reason.${reason}`)}</strong>{' '}
                  {names.join(', ')}
                  {more > 0 && ` ${t('importResult.more', { count: more })}`}
                  {reason === 'heic' && <Box sx={{ mt: 0.25 }}>{t('importResult.heicHint')}</Box>}
                </Box>
              ))}
            </Box>
          </Box>
        )}
      </Alert>
    </Snackbar>
  );
}
