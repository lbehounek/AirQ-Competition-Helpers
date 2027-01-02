import { useEffect, useRef, useState } from 'react';
import { CancelButton, focusInPlace, Frame, Line, NoticeBox, Progress } from '@airq/shared-project-file/screens';
import type { ShellLocale } from '@airq/shared-shell/texts';
import type { SafeReadStorage } from '@airq/shared-storage';
import { Box, Button, Checkbox, FormControlLabel, Typography } from '@mui/material';
import AccountCircleOutlined from '@mui/icons-material/AccountCircleOutlined';
import DeleteOutlined from '@mui/icons-material/DeleteOutlined';
import Logout from '@mui/icons-material/Logout';
import { isSafelyBackedUp } from '../backups';
import { loadRecord } from '../record';
import type { DriveAccount } from '../types';
import { driveTexts } from './texts';

export interface SignOutDialogProps {
  locale: ShellLocale;
  storage: SafeReadStorage;
  account: DriveAccount;
  competitions: ReadonlyArray<{ id: string; name: string }>;
  /** Delete one competition from this computer. Rejects when it could not. */
  onDelete: (competitionId: string) => Promise<void>;
  /** Signed out; `deleted` says whether the list on the page has changed. */
  onDone: (deleted: boolean) => void;
  onClose: () => void;
}

type Named = { id: string; name: string };
type Phase =
  | { at: 'checking' }
  | { at: 'asking'; safe: Named[]; notOffered: Named[] }
  | { at: 'working'; deleting: boolean }
  | { at: 'delete-failed' };

/**
 * Signing out, with the offer to take the backed-up competitions off this computer: on a
 * borrowed one they would stay for the next person. Only what Drive confirms right now as
 * a whole and current backup is offered, and it is asked once more before each is deleted.
 * With nothing backed up it signs out without a question. Mount it to open it.
 */
export function SignOutDialog({ locale, storage, account, competitions, onDelete, onDone, onClose }: SignOutDialogProps) {
  const t = driveTexts(locale);
  const [phase, setPhase] = useState<Phase>({ at: 'checking' });
  const [chosen, setChosen] = useState<ReadonlySet<string>>(new Set());
  const latest = useRef({ onDone, onDelete });
  useEffect(() => { latest.current = { onDone, onDelete }; });
  // Who is signing out, as it was when the dialog opened: the account is empty afterwards.
  const [{ accountId, email }] = useState(() => {
    const state = account.getState();
    return state.status === 'signed-in' ? { accountId: state.about.accountId as string | null, email: state.about.email } : { accountId: null, email: '' };
  });
  /** Whether something was deleted before a failure, for the page behind. */
  const wasDeleted = useRef(false);

  /** Sign out after deleting `ids`; each is confirmed by Drive once more right before. */
  const leave = async (ids: readonly string[]) => {
    setPhase({ at: 'working', deleting: ids.length > 0 });
    let failed = false;
    let deleted = false;
    for (const id of ids) {
      try {
        if (accountId === null || !(await isSafelyBackedUp(storage, account.send, accountId, id))) {
          failed = true;
          continue;
        }
        await latest.current.onDelete(id);
        deleted = true;
      } catch {
        failed = true;
      }
    }
    await account.signOut().catch(() => {});
    if (failed) {
      wasDeleted.current = deleted;
      setPhase({ at: 'delete-failed' });
    } else latest.current.onDone(deleted);
  };

  useEffect(() => {
    let stale = false;
    void (async () => {
      const safe: Named[] = [];
      const notOffered: Named[] = [];
      for (const competition of competitions) {
        const record = await loadRecord(storage, competition.id);
        // Only what this account has backed up is spoken about at all.
        if (!record?.fileId || accountId === null || record.account !== accountId) continue;
        ((await isSafelyBackedUp(storage, account.send, accountId, competition.id)) ? safe : notOffered).push(competition);
        if (stale) return;
      }
      if (stale) return;
      if (safe.length + notOffered.length === 0) return void leave([]);
      setChosen(new Set(safe.map(({ id }) => id)));
      setPhase({ at: 'asking', safe, notOffered });
    })();
    return () => { stale = true; };
    // Asked once, for the list as it was when the dialog opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const toggle = (id: string) => setChosen((now) => {
    const next = new Set(now);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const isWorking = phase.at === 'working';
  const close = () => {
    if (isWorking) return;
    if (phase.at === 'delete-failed') latest.current.onDone(wasDeleted.current);
    else onClose();
  };

  return (
    <Frame
      name={`sign-out-${phase.at}`}
      title={t('signOut.title')}
      onEscape={close}
      actions={(
        <>
          <CancelButton label={t(phase.at === 'delete-failed' ? 'action.close' : 'action.cancel')} onClick={close} disabled={isWorking} autoFocus={phase.at === 'delete-failed'} />
          {phase.at === 'asking' && (
            <>
              <Button ref={focusInPlace} data-action="sign-out-only" variant="outlined" startIcon={<Logout />} onClick={() => void leave([])}>{t('signOut.only')}</Button>
              {phase.safe.length > 0 && (
                <Button data-action="sign-out-delete" variant="contained" color="error" startIcon={<DeleteOutlined />} disabled={chosen.size === 0} onClick={() => void leave([...chosen])}>
                  {t('signOut.andDelete')}
                </Button>
              )}
            </>
          )}
        </>
      )}
    >
      {email && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, minWidth: 0 }}>
          <AccountCircleOutlined aria-hidden sx={{ color: 'text.secondary' }} />
          <Typography sx={{ fontWeight: 600, color: 'text.primary', overflowWrap: 'anywhere', minWidth: 0 }}>{email}</Typography>
        </Box>
      )}
      {phase.at === 'checking' && <Progress text={t('signOut.checking')} />}
      {phase.at === 'working' && <Progress text={t(phase.deleting ? 'signOut.deleting' : 'disconnect.working')} />}
      {phase.at === 'delete-failed' && <NoticeBox notice={{ severity: 'warning', lines: [t('signOut.deleteFailed')] }} />}
      {phase.at === 'asking' && (
        <>
          {phase.safe.length > 0 ? (
            <>
              <Line>{t('signOut.question')}</Line>
              <Box sx={{ display: 'grid', maxHeight: 220, overflowY: 'auto' }}>
                {phase.safe.map(({ id, name }) => (
                  <FormControlLabel
                    key={id}
                    data-offered={id}
                    control={<Checkbox size="small" checked={chosen.has(id)} onChange={() => toggle(id)} />}
                    label={<Typography sx={{ overflowWrap: 'anywhere', color: 'text.primary' }}>{name}</Typography>}
                    sx={{ mr: 0, alignItems: 'flex-start', '& .MuiFormControlLabel-label': { pt: '7px', minWidth: 0 } }}
                  />
                ))}
              </Box>
            </>
          ) : <Line>{t('signOut.none')}</Line>}
          {phase.notOffered.length > 0 && (
            <NoticeBox notice={{ severity: 'info', lines: [t('signOut.notOffered')], photos: phase.notOffered.map(({ name }) => name) }} />
          )}
          <Typography variant="body2">{t('signOut.keepFiles')} {t('signOut.google')}</Typography>
        </>
      )}
    </Frame>
  );
}
