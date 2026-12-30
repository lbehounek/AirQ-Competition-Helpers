/**
 * Photo-helper's discipline resolver. Delegates to `@airq/shared-discipline`
 * for the strict allowlist + console.error rule (the canonical
 * implementation), then applies photo-helper's own fallback chain, because
 * every consumer in this app needs a non-null Discipline:
 *
 *  - `AppApi.tsx` – `isPrecision` drops set 2, caps turning points at 9, etc.
 *  - `LabelingContext.tsx` – locks labeling to numbers
 *  - `useCompetitionSystem.ts` – gates competition mode + the track-set
 *    title migration (which PERSISTS, so a wrong value corrupts state)
 *
 * Chain: value resolved at boot -> `?discipline=` -> `'rally'`.
 *
 * The first link exists because the URL param is neither guaranteed nor always right.
 * A hand-typed URL has none, and a bookmark may be from before the discipline was
 * changed on the start page (2026-12-30). Either way the wrong one means wrong labels
 * and a spurious or missing second answer sheet on a PRINTED deliverable.
 * `utils/resolveBootDiscipline.ts` weighs the list of competitions, the URL and
 * map-corridors' persisted session exactly once, before the editor mounts — see its
 * docstring for the order and for why it has to be boot-time and not a hook. The URL is
 * read here again for the case that the boot ran out of time.
 *
 * The map-corridors app uses the shared parser directly instead, because it
 * has a meaningful third state (null = "use the persisted session
 * discipline") and reads that session synchronously from its own hook.
 */
import { parseDisciplineFromSearch } from '@airq/shared-discipline';
import type { Discipline } from '@airq/shared-discipline';

export type { Discipline } from '@airq/shared-discipline';

// Module-level on purpose. It is written exactly once by the boot gate in
// `main.tsx` before `createRoot`, then only read. It cannot be React state:
// `LabelingProvider` consumes it inside a `useState` initializer and
// `resolveDefaultLabeling` is a module-scope helper, so both need a plain
// synchronous read that is already correct on the very first render.
let bootDiscipline: Discipline | null = null;

/**
 * Publish the boot-resolved discipline. Called once from `main.tsx` before
 * the first render; pass `null` to clear it (tests, and the "we could not
 * determine it" outcome, which simply leaves the rally default in charge).
 */
export function setBootDiscipline(discipline: Discipline | null): void {
  bootDiscipline = discipline;
}

/**
 * Resolve the active discipline: the value resolved at boot first (the URL is one of
 * its sources), then the URL param alone, then
 * the historical `'rally'` default. Synchronous by construction — never
 * returns null, never changes value during a page's lifetime.
 */
export function resolveDiscipline(search: string): Discipline {
  return bootDiscipline ?? parseDisciplineFromSearch(search) ?? 'rally';
}
