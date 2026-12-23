import { Alert, Typography } from '@mui/material'
import type { IndexRecovery } from '@airq/competitions'
import { useI18n } from '../contexts/I18nContext'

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
  const { cause, competitionCount, unknownDiscipline } = recovery
  const messageKey =
    competitionCount === 0
      ? 'competition.recoveredNone'
      : cause === 'damaged'
        ? 'competition.recoveredDamaged'
        : 'competition.recoveredMissing'

  return (
    <Alert severity="warning" onClose={onDismiss} sx={{ borderRadius: 2 }}>
      {t(messageKey, { count: competitionCount })}
      {unknownDiscipline.length > 0 && (
        <Typography variant="body2" sx={{ mt: 1, overflowWrap: 'anywhere' }}>
          {t('competition.recoveredCheckDiscipline', { names: unknownDiscipline.join(', ') })}
        </Typography>
      )}
    </Alert>
  )
}
