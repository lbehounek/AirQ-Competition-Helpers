/**
 * The paper layout a competition is printed in when its session does not say.
 *
 * WHY this exists: the editor keeps the layout in the settings of the browser, for all
 * competitions together, and copies it into the session only when somebody clicks the
 * switch in that very competition. A saved competition without it would be printed in
 * another layout on the next computer, and nobody could tell afterwards.
 */
import { isWindowsApp } from '@airq/shared-platform';
import { LAYOUT_MODES, type LayoutMode } from './documents';

/** Where the editor keeps it (`LayoutModeContext.tsx`); a test compares the two. */
export const LAYOUT_SETTING = 'photo-layout-mode';

/**
 * What the editor would print in on this computer, for a competition that does not say.
 * Undefined when this page cannot know: in the Windows app every page has settings of
 * its own, so only the editor itself can tell, through `SaveProjectOptions.layoutMode`.
 */
export function layoutOfThisComputer(): LayoutMode | undefined {
  if (isWindowsApp()) return undefined;
  try {
    const stored = globalThis.localStorage?.getItem(LAYOUT_SETTING);
    return LAYOUT_MODES.find((mode) => mode === stored) ?? 'landscape';
  } catch {
    return 'landscape'; // the editor cannot read it either, and prints in this
  }
}
