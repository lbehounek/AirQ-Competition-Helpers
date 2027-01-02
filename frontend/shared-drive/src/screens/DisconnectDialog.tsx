import { useState } from 'react';
import { CancelButton, focusInPlace, Frame, Line, NoticeBox, Progress } from '@airq/shared-project-file/screens';
import type { ShellLocale } from '@airq/shared-shell/texts';
import { Button, Typography } from '@mui/material';
import LinkOff from '@mui/icons-material/LinkOff';
import type { DriveAccount } from '../types';
import { driveTexts } from './texts';

export interface DisconnectDialogProps {
  locale: ShellLocale;
  account: DriveAccount;
  onClose: () => void;
}

/**
 * Ends the permission at Google, for every computer at once. Asked first: afterwards the
 * app may not see its own backups any more, and they have to be opened as files.
 * Mount it to open it.
 */
export function DisconnectDialog({ locale, account, onClose }: DisconnectDialogProps) {
  const t = driveTexts(locale);
  const [phase, setPhase] = useState<'asking' | 'working' | 'failed'>('asking');

  const disconnect = async () => {
    setPhase('working');
    const confirmed = await account.disconnect().catch(() => false);
    if (confirmed) onClose();
    else setPhase('failed');
  };
  const close = () => { if (phase !== 'working') onClose(); };

  return (
    <Frame
      name={`disconnect-${phase}`}
      title={t('disconnect.title')}
      onEscape={close}
      actions={(
        <>
          <CancelButton label={t(phase === 'failed' ? 'action.close' : 'action.cancel')} onClick={close} disabled={phase === 'working'} autoFocus={phase === 'failed'} />
          {phase === 'asking' && (
            <Button ref={focusInPlace} data-action="confirm-disconnect" variant="contained" color="error" startIcon={<LinkOff />} onClick={() => void disconnect()}>{t('disconnect.confirm')}</Button>
          )}
        </>
      )}
    >
      {phase === 'asking' && (
        <>
          <Line>{t('disconnect.body')}</Line>
          <Typography variant="body2">{t('disconnect.detail')}</Typography>
        </>
      )}
      {phase === 'working' && <Progress text={t('disconnect.working')} />}
      {phase === 'failed' && <NoticeBox notice={{ severity: 'warning', lines: [t('disconnect.failed')] }} />}
    </Frame>
  );
}
