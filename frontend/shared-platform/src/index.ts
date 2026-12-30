// Where the page runs, and what differs there: the browser or the Windows app.
export type {
  ClipboardPhotos,
  CompetitionsBridge,
  ConfigRecovery,
  CreatedCompetition,
  ElectronBridge,
  PickedDirectory,
  ProjectFileBridge,
  RecoveryNotices,
  StartedSave,
  StorageBridge,
  ToolName,
  WrittenPart,
} from './bridge';
export { downloadBlob, goToStart, isWindowsApp, openTool } from './platform';
