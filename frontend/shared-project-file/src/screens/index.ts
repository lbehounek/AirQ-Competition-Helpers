/**
 * `@airq/shared-project-file/screens`: the dialogs for saving a competition to a file and
 * opening it, the same in all three apps and on Windows. Apart from the package itself,
 * so that whoever needs only the format does not load React.
 */
export { SaveProjectDialog, type SaveProjectDialogProps } from './SaveProjectDialog';
export { OpenProjectDialog, type OpenedProject, type OpenProjectDialogProps, type OldStayed, type ReplacedCompetition } from './OpenProjectDialog';
export { StartNewDialog, type StartNewDialogProps } from './StartNewDialog';
export { projectTexts, type ProjectTextKey, type Texts } from './texts';
