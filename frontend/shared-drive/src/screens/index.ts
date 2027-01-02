/**
 * `@airq/shared-drive/screens`: what the start page shows about the backup to Google
 * Drive. Apart from the package itself, so that the Windows main process and the tests of
 * the rules do not load React.
 */
export { useDriveScreens, type DriveScreens, type DriveScreensOptions } from './useDriveScreens';
export { BackupCard, type BackupCardProps, type SignInNote } from './BackupCard';
export { BackupLine, describeBackup, type BackupAction, type BackupLineProps } from './BackupLine';
export { BackUpDialog, type BackUpDialogProps } from './BackUpDialog';
export { OpenFromDriveDialog, type OpenFromDriveDialogProps } from './OpenFromDriveDialog';
export { SignOutDialog, type SignOutDialogProps } from './SignOutDialog';
export { DisconnectDialog, type DisconnectDialogProps } from './DisconnectDialog';
export { GoogleButton, type GoogleButtonProps } from './GoogleButton';
export { useAccountState, useBackups, tieToBackup, type Backups, type BackupView } from './useBackups';
export { driveTexts, isPersonalAccount, progressSizes, sizeText, whenText, type DriveTextKey, type DriveTexts } from './texts';
