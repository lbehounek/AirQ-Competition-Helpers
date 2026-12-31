// The competition opened in this browser tab while another tab held the list of
// competitions, so that it could not be noted there as the open one.
//
// WHY it is kept (2026-12-31): the start page remembered it only until the user went to a
// tool. Back on the start page another competition was the open one again, with its Delete
// button. `sessionStorage` lives as long as the tab does and is not shared with other tabs,
// which is just what "open here" means. Web only: in the Windows app nobody holds the list.
//
// It counts as long as the list still names the competition that was open then. A later
// choice, in this tab or another one, wins. When that competition is gone, the list names
// another one only because it had to: nobody chose it, so this one stays open.

import { setActive } from './ops';
import type { CompetitionsIndex } from './types';

const KEY = 'airq-opened-competition';

/** `insteadOf`: what the list named as the open one at that time. */
interface OpenedHere {
  id: string;
  insteadOf: string | null;
}

/** What is noted; null when nothing is, or when it is of no use. */
function noted(): OpenedHere | null {
  try {
    const value = JSON.parse(sessionStorage.getItem(KEY) ?? 'null') as Partial<OpenedHere> | null;
    return typeof value?.id === 'string' ? { id: value.id, insteadOf: value.insteadOf ?? null } : null;
  } catch {
    return null; // Blocked or damaged: then the list decides, as it always did.
  }
}

/** Nothing is open here that the list does not know. Call it once the list has been written. */
export function forgetOpenedHere(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // Blocked, so nothing is noted either.
  }
}

/** Note that `id` is open in this tab. `stored` is the list as it is in its file. */
export function rememberOpenedHere(stored: CompetitionsIndex, id: string): void {
  if (stored.activeCompetitionId === id) return forgetOpenedHere();
  try {
    sessionStorage.setItem(KEY, JSON.stringify({ id, insteadOf: stored.activeCompetitionId } satisfies OpenedHere));
  } catch (e) {
    console.warn('The open competition is not noted for this tab:', e);
  }
}

/**
 * The list as this tab has it: with the competition opened here as the open one. Returns
 * `stored` itself when there is none, and forgets one that is gone or that a later choice
 * has replaced.
 */
export function withOpenedHere(stored: CompetitionsIndex): CompetitionsIndex {
  const here = noted();
  if (!here) return stored;
  const isListed = (id: string) => stored.competitions.some((c) => c.id === id);
  const isUnchanged = here.insteadOf === stored.activeCompetitionId;
  const isGone = here.insteadOf !== null && !isListed(here.insteadOf);
  if (!isListed(here.id) || !(isUnchanged || isGone)) {
    forgetOpenedHere();
    return stored;
  }
  // Note what took its place, or the next choice in another tab would never win.
  if (isGone) rememberOpenedHere(stored, here.id);
  return setActive(stored, here.id);
}
