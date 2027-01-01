/**
 * `@airq/shared-project-file`: a whole competition in one file, and back.
 *
 *   const saved = await saveProject(storage, competitionId, { savedBy: { platform: 'web' } });
 *
 *   const checked = await checkProjectFile(file);            // writes nothing
 *   if (checked.status === 'ok') {
 *     await openProject(storage, checked.project, { fallbackName: 'Soutěž' });
 *   }
 *
 * Nothing here has a screen or a text for the user: every outcome is a typed result.
 * The format and the reasons for it: docs/architecture/project-file-design.md.
 */
export {
  contentMark,
  saveProject,
  type LossyPart,
  type SaveProjectOptions,
  type SaveProjectResult,
  type UnreadablePart,
} from './saveProject';
export {
  checkProjectFile,
  type CheckedProject,
  type CheckProjectOptions,
  type CheckProjectResult,
} from './checkProject';
export { openProject, type OpenProjectOptions, type OpenProjectResult } from './openProject';
export { cleanUpInterruptedOpenings, type CleanUpOptions } from './interrupted';
export { PART_BYTES, remoteBytes, type ByteSource, type ReadPart } from './bytes';
export { pickOnWindows, writeInBrowser, writeOnWindows, type PickedFile, type WriteOptions, type WriteResult } from './outside';
export { windowsBridge, windowsList, windowsPhotoReader, type WindowsBridge } from './windows';
export type { ProjectProgress } from './cancel';
export type { PhotoProblem, PhotoProblemReason } from './photos';
export { defaultLocks, storedList, type ProjectList, type ProjectLocks } from './places';
export type { PhotoName } from './shapes';
export type { LostVariants } from './variants';
export { FORMAT_VERSION, type LayoutMode } from './documents';
export { COMPETITIONS_DIR, existingDir } from './places';
export { toBlob } from './bytes';
