// 2026-12-28: a session from the time before competitions was moved under the
// default name even when the user had named it. The bar and the PDF take the name
// from the list, so the user's own name was gone.
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { createCompetition, readJSON } = vi.hoisted(() => ({ createCompetition: vi.fn(), readJSON: vi.fn() }));
vi.mock('../services/competitionService', () => ({
  competitionService: { getCompetitionsIndex: async () => ({ competitions: [] }), createCompetition },
}));
vi.mock('@airq/shared-storage', () => {
  const storage = {
    init: async () => ({ root: {}, sessions: {} }),
    ensureSessionDirs: async () => ({ dir: {}, photos: {} }),
    readJSON,
    deleteSessionDir: async () => {},
  };
  return { initStorage: async () => storage, getStorage: () => storage, loadOrCreateSessionId: () => 'session-1' };
});

import { migrationService } from '../services/migrationService';

const session = (competition_name: string) => ({
  id: 'session-1', version: 1, mode: 'track', competition_name,
  sets: { set1: { title: '', photos: [{ id: 'p1' }] }, set2: { title: '', photos: [] } },
});

describe('the name of a migrated session', () => {
  beforeEach(() => { createCompetition.mockReset().mockResolvedValue({ id: 'comp-1' }); });

  it.each([
    ['the user gave', 'Plasy 2024', 'Plasy 2024'],
    ['is the default when there was none', '  ', 'Soutěž 1'],
  ])('%s', async (_what, stored, expected) => {
    readJSON.mockResolvedValue(session(stored));
    const result = await migrationService.performMigration(() => 'Soutěž 1');
    expect(result.migrated).toBe(true);
    expect(createCompetition.mock.calls[0][0]).toBe(expected);
  });
});
