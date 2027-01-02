// Where the page runs, and what differs there: the browser or the Windows app.
export type {
  ClipboardPhotos,
  CompetitionsBridge,
  ConfigRecovery,
  CreatedCompetition,
  DriveBridge,
  DriveGateAnswer,
  DriveGateRequest,
  DriveSignInAnswer,
  ElectronBridge,
  PickedDirectory,
  ProjectFileBridge,
  RecoveryNotices,
  StartedSave,
  StorageBridge,
  ToolName,
  WrittenPart,
} from './bridge';
export { downloadBlob, askForBackup, goToStart, offersDriveBackup, takeBackupRequest, isWindowsApp, openTool } from './platform';
