import { describe, it, expect, vi, beforeEach } from 'vitest'
import type { CompetitionsIndex } from '@airq/competitions'
import { createMockStorage } from './support/mockStorage'

vi.mock('@airq/shared-storage', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@airq/shared-storage')>()
  return {
    ...actual,
    initStorage: vi.fn(),
  }
})

describe('LandingStorage', () => {
  let mock: ReturnType<typeof createMockStorage>

  beforeEach(async () => {
    vi.resetModules()
    mock = createMockStorage()
    const shared = await import('@airq/shared-storage')
    vi.mocked(shared.initStorage).mockResolvedValue(mock.storage)
  })

  it('returns empty index on fresh init and persists it', async () => {
    const { LandingStorage } = await import('../services/landingStorage')
    const ls = new LandingStorage()
    const idx = await ls.getIndex()
    expect(idx.competitions).toEqual([])
    expect(idx.activeCompetitionId).toBeNull()
    expect(idx.version).toBe(1)
    expect(mock.root.files.get('competitions-index.json')).toBeDefined()
  })

  it('createCompetition adds entry with discipline=rally and writes an empty session', async () => {
    const { LandingStorage } = await import('../services/landingStorage')
    const ls = new LandingStorage()
    const md = await ls.createCompetition('Test Comp')
    expect(md.name).toBe('Test Comp')
    expect(md.discipline).toBe('rally')
    expect(md.isActive).toBe(true)

    const idx = (await ls.getIndex()) as CompetitionsIndex
    expect(idx.competitions).toHaveLength(1)
    expect(idx.activeCompetitionId).toBe(md.id)

    const competitionsDir = mock.root.children.get('competitions')!
    const compDir = competitionsDir.children.get(md.id)!
    const session = compDir.files.get('session.json') as Record<string, unknown>
    expect(session.version).toBe(1)
    expect(session.mode).toBe('track')
    expect(session.competition_name).toBe('Test Comp')
    expect((session.sets as any).set1.title).toBe('SP - TPX')
    expect((session.sets as any).set2.title).toBe('TPX - FP')
    expect(session.setsTrack).toBeDefined()
    expect(session.setsTurning).toBeDefined()
  })

  it('deleteCompetition removes entry and reassigns active', async () => {
    const { LandingStorage } = await import('../services/landingStorage')
    const ls = new LandingStorage()
    const a = await ls.createCompetition('A')
    const b = await ls.createCompetition('B')
    const result = await ls.deleteCompetition(b.id)
    expect(result.activeCompetitionId).toBe(a.id)
    const idx = await ls.getIndex()
    expect(idx.competitions.map((c) => c.id)).toEqual([a.id])
    expect(idx.competitions[0].isActive).toBe(true)
  })

  // 2027-01-01: variants of a course are in a file of their own, which nothing here may forget.
  it('variants of a course are content, and are deleted with the competition', async () => {
    const { LandingStorage } = await import('../services/landingStorage')
    const ls = new LandingStorage()
    const { id } = await ls.createCompetition('A')
    const all = await mock.storage.getDirectoryHandle(mock.root, 'competitions')
    const corridors = await mock.storage.getDirectoryHandle(await mock.storage.getDirectoryHandle(all, id), 'corridors', { create: true })
    const isEmptyWith = async (variants: unknown) => {
      await mock.storage.writeJSON(corridors, 'variants.json', variants)
      return (await ls.getProgress(id)).isEmpty
    }
    expect((await ls.getProgress(id)).isEmpty).toBe(true)
    expect(await isEmptyWith({ version: 1, open: null, variants: [] })).toBe(true)
    expect(await isEmptyWith({ version: 1, open: null, variants: [{ id: 'v-1' }] })).toBe(false)
    vi.spyOn(mock.storage, 'readJSONResult').mockImplementation(async (_dir, name) => (
      name === 'variants.json' ? { status: 'unreadable', reason: 'io', message: 'busy' } : { status: 'ok', data: { sets: {} } as never }))
    expect((await ls.getProgress(id)).isEmpty).toBe(false)
    vi.mocked(mock.storage.readJSONResult).mockRestore()

    await ls.deleteCompetition(id)
    expect(mock.root.children.get('competitions')!.children.get(id)?.children.size ?? 0).toBe(0)
  })

  it('setDiscipline updates the metadata', async () => {
    const { LandingStorage } = await import('../services/landingStorage')
    const ls = new LandingStorage()
    const c = await ls.createCompetition('X')
    await ls.setDiscipline(c.id, 'precision')
    const idx = await ls.getIndex()
    expect(idx.competitions[0].discipline).toBe('precision')
  })

  it('a competition of ultralights has its class from the start, and it can be changed (2027-01-02)', async () => {
    const { LandingStorage } = await import('../services/landingStorage')
    const ls = new LandingStorage()
    const c = await ls.createCompetition('UL', 'ul', undefined, 'B')
    expect(c).toMatchObject({ discipline: 'ul', ulClass: 'B' })
    await ls.setUlClass(c.id, 'A')
    expect((await ls.getIndex()).competitions[0]).toMatchObject({ discipline: 'ul', ulClass: 'A' })
  })

  it('setActive switches the active competition', async () => {
    const { LandingStorage } = await import('../services/landingStorage')
    const ls = new LandingStorage()
    const a = await ls.createCompetition('A')
    const b = await ls.createCompetition('B')
    expect((await ls.getIndex()).activeCompetitionId).toBe(b.id)
    await ls.setActive(a.id)
    const idx = await ls.getIndex()
    expect(idx.activeCompetitionId).toBe(a.id)
    expect(idx.competitions.find((c) => c.id === a.id)?.isActive).toBe(true)
    expect(idx.competitions.find((c) => c.id === b.id)?.isActive).toBe(false)
  })

  it('getStorageStats derives percentUsed and isLow flags', async () => {
    const { LandingStorage } = await import('../services/landingStorage')
    const ls = new LandingStorage()
    const stats = await ls.getStorageStats()
    expect(stats.usedBytes).toBe(1024)
    expect(stats.quotaBytes).toBe(10_240)
    expect(stats.percentUsed).toBe(10)
    expect(stats.isLow).toBe(false)
    expect(stats.isCritical).toBe(false)
  })
})
