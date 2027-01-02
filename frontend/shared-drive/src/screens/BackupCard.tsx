import type { ReactNode } from 'react';
import type { ShellLocale } from '@airq/shared-shell/texts';
import { Alert, Box, Button, Checkbox, Chip, CircularProgress, Divider, FormControlLabel, LinearProgress, Link, Paper, Typography } from '@mui/material';
import AccountCircleOutlined from '@mui/icons-material/AccountCircleOutlined';
import BackupOutlined from '@mui/icons-material/BackupOutlined';
import Close from '@mui/icons-material/Close';
import CloudDownloadOutlined from '@mui/icons-material/CloudDownloadOutlined';
import LinkOff from '@mui/icons-material/LinkOff';
import Logout from '@mui/icons-material/Logout';
import PrivacyTipOutlined from '@mui/icons-material/PrivacyTipOutlined';
import StorageOutlined from '@mui/icons-material/StorageOutlined';
import type { AccountState } from '../types';
import { GoogleButton } from './GoogleButton';
import { driveTexts, isPersonalAccount, sizeText, type DriveTextKey } from './texts';

/** Why the last click on the sign-in button changed nothing. */
export type SignInNote = 'blocked' | 'denied' | 'failed' | 'offline';

export interface BackupCardProps {
  locale: ShellLocale;
  account: AccountState;
  /** The backup of the open competition; shown above the rest. */
  line?: ReactNode;
  note: SignInNote | null;
  /** The Windows app opens the system browser and may keep the user signed in. */
  isDesktop: boolean;
  /** Windows: the tick "stay signed in", when the system can keep it safely. */
  remember?: { on: boolean; onChange: (on: boolean) => void };
  /** Windows: the sign-in is kept on this computer after the app is closed. */
  stays?: boolean;
  /** Where the privacy page is; without it no link is shown. */
  privacyHref?: string;
  /** The page is busy with something else; nothing can be started. */
  disabled?: boolean;
  onSignIn: () => void;
  onCancelSignIn: () => void;
  onOpenFromDrive: () => void;
  onSignOut: () => void;
  onDisconnect: () => void;
}

const NOTE_TEXT: Record<SignInNote, DriveTextKey> = {
  blocked: 'signIn.blocked', denied: 'signIn.denied', failed: 'signIn.failed', offline: 'signIn.offline',
};

/** A line of the account part: an icon and what it says. */
const Fact = ({ icon, children }: { icon: ReactNode; children: ReactNode }) => (
  <Box sx={{ display: 'flex', alignItems: 'flex-start', gap: 1, minWidth: 0 }}>
    <Box aria-hidden sx={{ display: 'flex', color: 'text.secondary', pt: '2px', '& svg': { fontSize: 20 } }}>{icon}</Box>
    <Box sx={{ minWidth: 0, flex: 1 }}>{children}</Box>
  </Box>
);

/**
 * The one place of the start page where signing in, the account and the backup of the open
 * competition live. It never moves or pops up: who does not want Google reads one calm
 * sentence and goes on, and a wait or its result is always where the click was.
 */
export function BackupCard({ locale, account, line, note, isDesktop, remember, stays = false, privacyHref, disabled = false, onSignIn, onCancelSignIn, onOpenFromDrive, onSignOut, onDisconnect }: BackupCardProps) {
  const t = driveTexts(locale);
  const privacy = privacyHref && (
    <Link href={privacyHref} target="_blank" rel="noopener noreferrer" variant="body2" data-action="privacy" sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.5 }}>
      <PrivacyTipOutlined sx={{ fontSize: 18 }} />
      {t('account.privacy')}
    </Link>
  );

  const body = () => {
    if (account.status === 'signing-in') {
      return (
        <Box role="status" data-sign-in="waiting" sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1.5 }}>
          <CircularProgress size={22} />
          <Typography sx={{ flex: '1 1 220px', minWidth: 0, color: 'text.primary' }}>{t(isDesktop ? 'signIn.waitingWindows' : 'signIn.waiting')}</Typography>
          <Button data-action="cancel-sign-in" startIcon={<Close />} onClick={onCancelSignIn}>{t('signIn.cancel')}</Button>
        </Box>
      );
    }
    if (account.status === 'signed-out') {
      return (
        <>
          {line}
          {line && <Divider />}
          <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 3, rowGap: 1.5 }}>
            <Typography variant="body2" sx={{ flex: '1 1 300px', minWidth: 0 }}>{t('card.purpose')}</Typography>
            <GoogleButton label={t('google.signIn')} onClick={onSignIn} disabled={disabled} />
          </Box>
          {remember && (
            <FormControlLabel
              sx={{ mt: -0.5 }}
              control={<Checkbox size="small" checked={remember.on} onChange={(event) => remember.onChange(event.target.checked)} />}
              label={<Typography variant="body2">{t('signIn.remember')}</Typography>}
            />
          )}
          {note && <Alert severity={note === 'blocked' ? 'info' : 'warning'} data-sign-in-note={note}>{t(NOTE_TEXT[note])}</Alert>}
          {privacy}
        </>
      );
    }
    const { email, limit, usage } = account.about;
    const free = limit === null ? null : Math.max(limit - usage, 0);
    return (
      <>
        {line}
        {line && <Divider />}
        <Box sx={{ display: 'grid', gap: 1 }}>
          <Fact icon={<AccountCircleOutlined />}>
            <Typography data-account sx={{ fontWeight: 600, color: 'text.primary', overflowWrap: 'anywhere' }} aria-label={`${t('account.signedIn')}: ${email}`}>{email}</Typography>
          </Fact>
          <Fact icon={<StorageOutlined />}>
            <Typography variant="body2">
              {free === null ? t('account.unlimited') : t('account.free', { free: sizeText(locale, free), limit: sizeText(locale, limit!) })}
            </Typography>
            {limit !== null && limit > 0 && (
              <LinearProgress aria-hidden variant="determinate" value={Math.min(100, Math.round((usage / limit) * 100))} color={free! < 1024 ** 3 ? 'warning' : 'primary'} sx={{ mt: 0.5, maxWidth: 240, borderRadius: 1 }} />
            )}
          </Fact>
        </Box>
        {!isPersonalAccount(email) && <Alert severity="info" data-company-note>{t('account.company')}</Alert>}
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
          <Button data-action="open-from-drive" variant="outlined" size="small" startIcon={<CloudDownloadOutlined />} disabled={disabled} onClick={onOpenFromDrive} sx={{ px: 1.5 }}>{t('account.openFromDrive')}</Button>
          <Button data-action="sign-out" size="small" startIcon={<Logout />} onClick={onSignOut} sx={{ px: 1.5 }}>{t('account.signOut')}</Button>
          <Button data-action="disconnect" size="small" color="inherit" startIcon={<LinkOff />} onClick={onDisconnect} sx={{ px: 1.5, color: 'text.secondary' }}>{t('account.disconnect')}</Button>
        </Box>
        <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', columnGap: 2, rowGap: 0.5 }}>
          {/* How long the sign-in lasts here: the first thing to know on a computer that is not one's own. */}
          <Typography variant="caption" data-sign-in-lasts={isDesktop ? (stays ? 'kept' : 'app') : 'page'} sx={{ flex: '1 1 240px' }}>
            {t(isDesktop ? (stays ? 'account.kept' : 'account.untilAppClosed') : 'account.untilClosed')}
          </Typography>
          {privacy}
        </Box>
      </>
    );
  };

  return (
    <Paper variant="outlined" component="section" data-drive-card={account.status} aria-labelledby="drive-card-title" sx={{ borderRadius: 3, px: { xs: 2, sm: 3 }, py: 2, display: 'grid', gap: 1.5 }}>
      <Box sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
        <BackupOutlined color="primary" aria-hidden />
        <Typography id="drive-card-title" component="h2" sx={{ fontWeight: 700, color: 'text.primary' }}>{t('card.title')}</Typography>
        {account.status === 'signed-out' && <Chip size="small" label={t('card.optional')} sx={{ height: 20, fontSize: 12 }} />}
      </Box>
      {body()}
    </Paper>
  );
}
