/** Short ways through the package for tests that are about something else. */
import type { SafeReadStorage } from '@airq/shared-storage';
import { expect } from 'vitest';
import { checkProjectFile, openProject, saveProject, type ByteSource, type CheckedProject, type OpenProjectOptions, type ProjectLocks } from '../../src/index';

export const SAVED_AT = new Date('2026-12-29T12:00:00.000Z');
export const OPENED_AT = new Date('2026-12-30T08:00:00.000Z');

/** Nobody else is there. A test replaces the part it is about. */
export const noLocks: ProjectLocks = {
  withCompetition: (_id, run) => run(),
  tryCompetition: async (_id, run) => { await run(); return true; },
  withList: (run) => run(),
};

/** Narrow a result to the outcome the test expects, or fail with the whole result. */
export function as<R extends { status: string }, S extends R['status']>(result: R, status: S): Extract<R, { status: S }> {
  expect(result).toMatchObject({ status });
  return result as Extract<R, { status: S }>;
}

/** Save as the web does: there the file is always a real `Blob`. */
export async function save(storage: SafeReadStorage, id: string) {
  const saved = as(await saveProject(storage, id, { savedBy: { platform: 'web', appVersion: '1.2.3' }, now: SAVED_AT }), 'saved');
  expect(saved.file).toBeInstanceOf(Blob);
  return { ...saved, file: saved.file as Blob };
}

export const check = async (file: ByteSource): Promise<CheckedProject> => as(await checkProjectFile(file), 'ok').project;

export const open = async (storage: SafeReadStorage, file: ByteSource, options: Partial<OpenProjectOptions> = {}) =>
  as(await openProject(storage, await check(file), { fallbackName: 'Soutěž', now: OPENED_AT, ...options }), 'opened');
