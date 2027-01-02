import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import type { PickedFile } from '@airq/shared-project-file';
import type { ShellLocale } from '@airq/shared-shell/texts';
import type { SafeReadStorage, TabApp } from '@airq/shared-storage';
import type { BackUpOptions } from '../backUp';
import type { BackupEntry } from '../backups';
import type { DriveAccount } from '../types';
import { BackUpDialog } from './BackUpDialog';
import { BackupCard, type SignInNote } from './BackupCard';
import { BackupLine, type BackupAction } from './BackupLine';
import { DisconnectDialog } from './DisconnectDialog';
import { OpenFromDriveDialog } from './OpenFromDriveDialog';
import { noteOf } from './signInNote';
import { SignOutDialog } from './SignOutDialog';
import { tieToBackup, useBackups } from './useBackups';

export interface DriveScreensOptions {
  locale: ShellLocale;
  account: DriveAccount;
  storage: SafeReadStorage;
  isDesktop: boolean;
  /** Every competition on the page. */
  competitions: ReadonlyArray<{ id: string; name: string }>;
  /** The open competition, whose backup the card shows. */
  openId: string | null;
  /** Changes whenever the page has loaded its list again. */
  version: unknown;
  /** The page is busy with something else; nothing can be started. */
  busy: boolean;
  privacyHref?: string;
  /** The app this is shown in; it holds the competition itself, so it is no "other tab". */
  app?: TabApp;
  isOpenElsewhere: (competitionId: string) => Promise<boolean>;
  /** A backup was fetched; the page opens it as it opens any file. */
  onOpenFile: (file: PickedFile) => void;
  /** Delete a competition from this computer, without asking. */
  onDelete: (competitionId: string) => Promise<void>;
  /** Competitions were deleted; the page loads its list again. */
  onListChanged: () => void;
}

type Dialog =
  | { kind: 'backup'; id: string; allow?: Pick<BackUpOptions, 'allowExposed' | 'startAgain'> }
  | { kind: 'list'; only?: string }
  | { kind: 'sign-out' }
  | { kind: 'disconnect' };

export interface DriveScreens {
  /** The card of the start page. */
  card: ReactNode;
  /** The line of one competition in a list; nothing for one the backup has never touched while nobody is signed in. */
  line: (competitionId: string) => ReactNode;
  /** The dialog that is open, if any. */
  dialogs: ReactNode;
  isDialogOpen: boolean;
  /** Open the backup dialog of a competition, as the menu of the map and the editor does. */
  backUp: (competitionId: string) => void;
  /**
   * The page has opened the file it got from `onOpenFile` as this competition: it is
   * shown as backed up and its next backup goes into the same file.
   */
  tieOpened: (competitionId: string) => Promise<void>;
  /** The page has closed that file without opening it. */
  forgetPicked: () => void;
}

/**
 * Everything the start page shows about the backup to Drive, in one piece: the page gives
 * its list and gets a card, a line per competition and the dialogs. It keeps the rule
 * that one thing talks to Drive at a time: no backup runs by itself while a dialog is open.
 */
export function useDriveScreens(options: DriveScreensOptions): DriveScreens {
  const { locale, account, storage, isDesktop, competitions, openId, version, busy, privacyHref, app, isOpenElsewhere, onOpenFile, onDelete, onListChanged } = options;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [note, setNote] = useState<SignInNote | null>(null);
  const [remember, setRemember] = useState(account.remembers?.on ?? false);
  /** The backup whose file the page is just opening. */
  const picked = useRef<BackupEntry | null>(null);
  const ids = competitions.map(({ id }) => id);
  const backups = useBackups({ account, storage, competitionIds: ids, version, isOpenElsewhere, mayRunAlone: dialog === null });
  const signedIn = backups.account.status === 'signed-in';
  const nameOf = (id: string) => competitions.find((competition) => competition.id === id)?.name ?? '';

  // What was said about a failed sign-in is not true any more once somebody is signed in.
  useEffect(() => { if (signedIn) setNote(null); }, [signedIn]);

  /** Straight from the click, or the browser does not open Google's window. */
  const signIn = async () => {
    setNote(null);
    setNote(noteOf(await account.signIn({ remember })));
  };

  const act = (id: string, action: BackupAction) => {
    if (action === 'cancel') return backups.cancel(id);
    if (action === 'open-newer') {
      const view = backups.views[id];
      return setDialog({ kind: 'list', only: view?.at === 'newer' ? view.fileId : undefined });
    }
    setDialog({ kind: 'backup', id, allow: action === 'anyway' ? { allowExposed: true } : action === 'again' ? { startAgain: true } : undefined });
  };

  const line = (id: string, prominent = false): ReactNode => {
    const view = backups.views[id];
    // Nobody signed in and never backed up: the page says nothing, as for a person without Google.
    if (!view || (view.at === 'local' && !signedIn)) return null;
    return <BackupLine locale={locale} name={nameOf(id)} view={view} signedIn={signedIn} disabled={busy} prominent={prominent} onAction={(action) => act(id, action)} />;
  };

  const close = useCallback(() => setDialog(null), []);
  const { reload } = backups;

  return {
    card: (
      <BackupCard
        locale={locale}
        account={backups.account}
        line={openId ? line(openId, true) : undefined}
        note={note}
        isDesktop={isDesktop}
        remember={account.remembers?.available ? { on: remember, onChange: setRemember } : undefined}
        stays={account.remembers?.on === true}
        privacyHref={privacyHref}
        disabled={busy}
        onSignIn={() => void signIn()}
        onCancelSignIn={() => account.cancelSignIn()}
        onOpenFromDrive={() => setDialog({ kind: 'list' })}
        onSignOut={() => setDialog({ kind: 'sign-out' })}
        onDisconnect={() => setDialog({ kind: 'disconnect' })}
      />
    ),
    line: (id) => line(id),
    isDialogOpen: dialog !== null,
    backUp: (id) => setDialog({ kind: 'backup', id }),
    async tieOpened(competitionId) {
      const entry = picked.current;
      picked.current = null;
      if (!entry) return;
      await tieToBackup(storage, competitionId, account, entry);
      reload();
    },
    forgetPicked: () => { picked.current = null; },
    dialogs: dialog && (
      dialog.kind === 'backup' ? (
        <BackUpDialog
          // A new dialog for another competition, never the old one with its result.
          key={dialog.id}
          locale={locale}
          storage={storage}
          account={account}
          competitionId={dialog.id}
          name={nameOf(dialog.id)}
          allow={dialog.allow}
          isDesktop={isDesktop}
          app={app}
          onChanged={reload}
          onClose={close}
        />
      ) : dialog.kind === 'list' ? (
        <OpenFromDriveDialog
          locale={locale}
          account={account}
          isDesktop={isDesktop}
          only={dialog.only}
          onPicked={(file, entry) => {
            picked.current = entry;
            setDialog(null);
            onOpenFile(file);
          }}
          onClose={close}
        />
      ) : dialog.kind === 'sign-out' ? (
        <SignOutDialog
          locale={locale}
          storage={storage}
          account={account}
          competitions={competitions}
          onDelete={onDelete}
          onDone={(deleted) => {
            setDialog(null);
            if (deleted) onListChanged();
          }}
          onClose={close}
        />
      ) : <DisconnectDialog locale={locale} account={account} onClose={close} />
    ),
  };
}
