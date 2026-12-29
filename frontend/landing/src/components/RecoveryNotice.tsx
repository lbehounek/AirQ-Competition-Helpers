import { Alert, Typography } from '@mui/material'
import type { IndexRecovery } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'
import type { ConfigRecovery } from '../services/startPageStorage'

interface Props {
  recovery: IndexRecovery
  onDismiss: () => void
}

/**
 * Tells the user that the list of competitions had to be rebuilt, and which of
 * them need their discipline checked.
 *
 * It must be said, not just logged: a competition with an unknown discipline is
 * treated as rally, which prints the wrong labels and an extra answer sheet.
 */
export function RecoveryNotice({ recovery, onDismiss }: Props) {
  const { t } = useI18n()
  const { cause, competitionCount, unknownDiscipline, damagedCopy } = recovery
  const messageKey =
    competitionCount === 0
      ? 'competition.recoveredNone'
      : cause === 'damaged'
        ? 'competition.recoveredDamaged'
        : 'competition.recoveredMissing'

  return (
    <Alert severity="warning" onClose={onDismiss} closeText={t('app.close')} sx={{ borderRadius: 2 }}>
      {/* Only the Windows texts name the file: there the user can find it. */}
      {t(messageKey, { count: competitionCount, file: damagedCopy ?? '' })}
      {unknownDiscipline.length > 0 && (
        <Typography variant="body2" sx={{ mt: 1, overflowWrap: 'anywhere' }}>
          {t('competition.recoveredCheckDiscipline', { names: unknownDiscipline.join(', ') })}
        </Typography>
      )}
    </Alert>
  )
}

/**
 * Tells the user of the Windows app that its settings file was repaired, or that it
 * could not be: without the map keys the maps stay empty and nothing else says why.
 */
export function ConfigNotice({ recovery, onDismiss }: { recovery: ConfigRecovery; onDismiss: () => void }) {
  const { t } = useI18n()
  return (
    <Alert severity={recovery.restored ? 'info' : 'warning'} onClose={onDismiss} closeText={t('app.close')} sx={{ borderRadius: 2, overflowWrap: 'anywhere' }}>
      {t(recovery.restored ? 'competition.configRestored' : 'competition.configLost', { file: recovery.damagedCopy })}
    </Alert>
  )
}
