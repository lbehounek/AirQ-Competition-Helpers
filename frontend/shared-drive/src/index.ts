/**
 * `@airq/shared-drive`: backup of competitions to the user's own Google Drive.
 *
 *   const account = createWebAccount({ clientId });           // or windowsAccount(bridge)
 *   await account.signIn();                                   // from a click
 *   await backUp({ storage, send: account.send, competitionId });
 *   const backups = await listBackups(account.send);
 *
 * Nothing here has a screen or a text for the user; those are in `./screens`.
 * How it works and why: docs/DRIVE_BACKUP.md.
 */
export { DriveError, type AccountState, type BackupOrigin, type BackupProps, type DriveAbout, type DriveAccount, type DriveFailure, type DriveFile, type DriveSend, type PartAnswer, type SignInResult, type UploadTarget } from './types';
export { DRIVE_FILE_SCOPE, GOOGLE, webClientId } from './config';
export { driveHttp, isUploadAddress, type DriveHttpOptions } from './driveHttp';
export { createWebAccount, loadGoogleLibrary, type WebAccountOptions } from './webAccount';
export { bridgeFetch, createWindowsAccount, type WindowsAccountOptions } from './windowsAccount';
export { AUTO_LIMIT_BYTES, KEEP_FREE_BYTES, PART_BYTES, backUp, backupFolder, listAll, type BackUpOptions, type BackUpProgress, type BackUpResult, type SavedProject } from './backUp';
export { downloadBackup, isSafelyBackedUp, listBackups, type BackupEntry } from './backups';
export { RECORD_FILE, loadRecord, readRecord, storeRecord, type BackupProblem, type BackupRecord } from './record';
export { backupState, type BackupState } from './state';
export { withBackupLock } from './lock';
export { BACKUP_FOLDER_NAME, backupFileName, driveAddress, fitProperty, isCode, newCode } from './names';
