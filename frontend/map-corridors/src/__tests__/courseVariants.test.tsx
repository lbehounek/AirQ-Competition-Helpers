/**
 * `corridors/variants.json` of the open competition: what is there is never lost or written
 * over without a copy, the newest change always wins, and the user can be told what happened.
 *
 * The real hook runs over both real storages, the browser's and the one of the Windows app.
 */
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { useLayoutEffect } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { appendPoint, EMPTY_DRAWING, type CourseDrawing } from '@airq/shared-route-network'
import type { DirectoryHandle, SafeReadStorage } from '@airq/shared-storage'
import { storedVariants, type CourseVariants } from '@airq/shared-project-file/variants'
import { BACKENDS, type Backend } from '../../../shared-project-file/__tests__/support/backends'
import { addVariant, deleteVariant, renameVariant } from '../variants/variantEdits'
import { useCourseVariants, type CourseVariantsStore } from '../hooks/useCourseVariants'

const DRAWING = [[14, 50], [14.1, 50.1]].reduce<CourseDrawing>(
  (made, [lng, lat], i) => appendPoint(made, { id: `p${i}`, at: [lng, lat] }), EMPTY_DRAWING)
const variant = (id: string, name: string) => ({ id, name, savedAt: '2027-01-01T10:00:00.000Z', drawing: DRAWING })
const STORED: CourseVariants = { open: 'v-1', variants: [variant('v-1', 'A'), variant('v-2', 'B')] }

let backend: Backend
let storage: SafeReadStorage
let competitionDir: DirectoryHandle
let corridors: DirectoryHandle
/** Runs before every write of a file; may wait or throw. */
let beforeWrite: (name: string) => void | Promise<void>
let api: CourseVariantsStore
const closeIfDeleted = vi.fn(async () => {})

/** The hook on a page; `api` is what it gave with the last render. */
function Page({ dir }: { dir: DirectoryHandle | null }) {
  const store = useCourseVariants({ storage, competitionDir: dir, closeIfDeleted })
  useLayoutEffect(() => { api = store })
  return null
}
const named = (name: string) => addVariant(api.getVariants()!, DRAWING, { name, fallback: 'X' })
const add = (name: string) => api.change(() => named(name))
const names = () => (api.state.status === 'ready' ? api.state.variants.variants.map((v) => v.name) : api.state.status)
const read = (name = 'variants.json') => storage.readJSONResult<ReturnType<typeof storedVariants>>(corridors, name)
const namesOnDisk = async () => {
  const answer = await read()
  return answer.status === 'ok' ? answer.data.variants.map((v) => v.name) : answer.status
}
const files = async () => (await storage.listDirectory(corridors)).map(({ name }) => name).sort()
const copies = async () => (await files()).filter((name) => /^variants\.damaged-[\dTZ-]+\.json$/.test(name))
const settle = (ms = 20) => act(async () => { await new Promise((r) => setTimeout(r, ms)) })
/** Open the competition on a page of its own. */
async function open() {
  cleanup()
  const page = render(<Page dir={competitionDir} />)
  await waitFor(() => expect(api.state.status).not.toMatch(/closed|loading/))
  return page
}
async function openWith(content: unknown) {
  await storage.writeJSON(corridors, 'variants.json', content)
  return open()
}
/** Resolves with what a change reported about storing. */
const stored = (change: () => ReturnType<CourseVariantsStore['change']>) => act(async () => {
  const result = change()
  return result.ok ? result.stored : result.reason
})
const fullDisk = () => new DOMException('The quota has been exceeded.', 'QuotaExceededError')

for (const { name, create } of BACKENDS) {
  describe(name, () => {
    beforeEach(async () => {
      backend = create()
      beforeWrite = () => {}
      closeIfDeleted.mockClear()
      storage = new Proxy(backend.storage, {
        get(target, key) {
          const value: unknown = Reflect.get(target, key, target)
          if (typeof value !== 'function') return value
          return async (...args: unknown[]) => {
            if (key === 'writeJSON') await beforeWrite(String(args[1]))
            return value.apply(target, args)
          }
        },
      })
      const { root } = await storage.init()
      const all = await storage.getDirectoryHandle(root, 'competitions', { create: true })
      competitionDir = await storage.getDirectoryHandle(all, 'comp-1', { create: true })
      corridors = await storage.getDirectoryHandle(competitionDir, 'corridors', { create: true })
      for (const level of ['error', 'warn'] as const) vi.spyOn(console, level).mockImplementation(() => {})
    })
    afterEach(() => {
      cleanup()
      backend.dispose()
      vi.restoreAllMocks()
    })

    it('a competition without variants has none, and opening it makes no file', async () => {
      await open()
      expect(api.state).toEqual({ status: 'ready', variants: { open: null, variants: [] }, lost: { all: false, names: [] } })
      await settle()
      expect(await files()).toEqual([])
      expect(api.saveStatus).toBe('idle')
    })

    it('a change is there at once, stored, and comes back', async () => {
      await openWith(storedVariants(STORED))
      expect(names()).toEqual(['A', 'B'])
      expect(await stored(() => add('C'))).toBe(true)
      expect(api.saveStatus).toBe('saved')
      expect(api.hasUnsavedVariants()).toBe(false)
      const kept = api.getVariants()
      await open()
      expect(api.getVariants()).toEqual(kept)
      expect(names()).toEqual(['A', 'B', 'C'])
    })

    it('two changes in a row both count, and going back stores what was before', async () => {
      await openWith(storedVariants(STORED))
      const before = api.getVariants()!
      await act(async () => {
        api.change((all) => renameVariant(all, 'v-1', 'po silnici'))
        api.change((all) => deleteVariant(all, 'v-2'))
      })
      expect(names()).toEqual(['po silnici'])
      expect(await act(() => api.restore(before))).toBe(true)
      expect(names()).toEqual(['A', 'B'])
      expect(await read()).toEqual({ status: 'ok', data: storedVariants(STORED) })
    })

    it('a refused change changes and stores nothing', async () => {
      await openWith(storedVariants(STORED))
      beforeWrite = () => { throw new Error('nothing should be written') }
      expect(await stored(() => api.change((all) => deleteVariant(all, 'x')))).toBe('missing')
      // And an edit that changes nothing is not written either.
      expect(await stored(() => api.change((all) => renameVariant(all, 'v-1', 'A')))).toBe(true)
      expect(api.saveStatus).toBe('idle')
    })

    it('the newest change is stored last, also when the first write is slow', async () => {
      await open()
      const written: string[] = []
      let release = () => {}
      beforeWrite = (file) => {
        written.push(file)
        return written.length === 1 ? new Promise((r) => { release = r }) : undefined
      }
      await act(async () => { add('A') })
      await act(async () => { add('B'); add('C') })
      expect(api.saveStatus).toBe('saving')
      expect(written).toHaveLength(1)
      await act(async () => { release() })
      await waitFor(() => expect(api.saveStatus).toBe('saved'))
      expect(await namesOnDisk()).toEqual(['A', 'B', 'C'])
      // One write for the newest state, not one for each change.
      expect(written).toHaveLength(2)
    })

    it.each([
      ['a full disk in the browser', fullDisk, 'no-space'],
      ['a full disk on Windows', () => new Error("Error invoking remote method 'storage-write-json': Error: ENOSPC: no space left on device"), 'no-space'],
      ['anything else', () => new Error('EBUSY'), 'failed'],
    ] as const)('says that %s refused it, keeps it, and stores it later', async (_what, error, problem) => {
      await openWith(storedVariants(STORED))
      beforeWrite = () => { throw error() }
      expect(await stored(() => add('C'))).toBe(false)
      expect([api.saveStatus, api.saveProblem]).toEqual(['failed', problem])
      expect(names()).toEqual(['A', 'B', 'C'])
      expect(api.hasUnsavedVariants()).toBe(true)
      expect(await namesOnDisk()).toEqual(['A', 'B'])
      // Perhaps the competition is gone.
      expect(closeIfDeleted).toHaveBeenCalledOnce()

      beforeWrite = () => {}
      expect(await act(() => api.flushVariants())).toBe(true)
      expect([api.saveStatus, api.saveProblem]).toEqual(['saved', null])
      expect(await namesOnDisk()).toEqual(['A', 'B', 'C'])
    })

    it('leaving the page stores the newest state at once, behind a write that hangs', async () => {
      await open()
      let isFirst = true
      beforeWrite = () => {
        if (!isFirst) return undefined
        isFirst = false
        return new Promise(() => {})
      }
      await act(async () => { add('A'); add('B') })
      api.flushVariantsOnUnload()
      await waitFor(async () => expect(await namesOnDisk()).toEqual(['A', 'B']))
    })

    describe('a damaged file', () => {
      it('is left alone until the user decides; then a copy is made before the first write', async () => {
        const damaged = { half: 'of something' }
        await openWith(damaged)
        expect(api.state).toEqual({ status: 'damaged' })
        expect(await stored(() => api.change(() => { throw new Error('not called') }))).toBe('not-ready')
        expect(await act(() => api.restore(STORED))).toBe(false)
        expect(await read()).toEqual({ status: 'ok', data: damaged })

        act(() => api.startOver())
        expect(names()).toEqual([])
        expect(await copies(), 'nothing is written by the decision alone').toEqual([])
        expect(await stored(() => add('A'))).toBe(true)
        expect(await read((await copies())[0])).toEqual({ status: 'ok', data: damaged })
        expect(await namesOnDisk()).toEqual(['A'])
        await stored(() => add('B'))
        expect(await copies(), 'one copy is enough').toHaveLength(1)
      })

      it('is not written over when the copy fails', async () => {
        await openWith({ half: 'of something' })
        beforeWrite = (file) => { if (file.startsWith('variants.damaged-')) throw fullDisk() }
        act(() => api.startOver())
        expect(await stored(() => add('A'))).toBe(false)
        expect(api.saveProblem).toBe('no-space')
        api.flushVariantsOnUnload()
        await settle()
        expect(await namesOnDisk().catch(() => 'damaged')).toBe('damaged')
      })

      it('with one bad variant shows the others, names the bad one, and keeps it in a copy', async () => {
        const content = storedVariants(STORED)
        const broken = { ...content, variants: [content.variants[0], { ...content.variants[1], drawing: { points: 'x' } }] }
        await openWith(broken)
        expect(names()).toEqual(['A'])
        expect(api.state).toMatchObject({ lost: { all: false, names: ['B'] } })
        expect(await copies()).toEqual([])
        expect(await stored(() => add('C'))).toBe(true)
        expect(await read((await copies())[0])).toEqual({ status: 'ok', data: broken })
        expect(await namesOnDisk()).toEqual(['A', 'C'])
      })
    })

    it('a file of a later version is not changed by anything', async () => {
      const newer = { version: 2, open: null, variants: [], groups: [] }
      await openWith(newer)
      expect(api.state).toEqual({ status: 'newer' })
      act(() => api.startOver())
      expect(await stored(() => api.change(() => { throw new Error('not called') }))).toBe('not-ready')
      expect(await read()).toEqual({ status: 'ok', data: newer })
    })

    it('a file that cannot be read now is not taken for an empty one', async () => {
      await storage.writeJSON(corridors, 'variants.json', storedVariants(STORED))
      const readResult = vi.spyOn(backend.storage, 'readJSONResult').mockResolvedValue({ status: 'unreadable', reason: 'io', message: 'busy' })
      await open()
      expect(api.state).toEqual({ status: 'unavailable' })
      act(() => api.startOver())
      expect(api.state).toEqual({ status: 'unavailable' })

      readResult.mockRestore()
      act(() => api.retry())
      await waitFor(() => expect(names()).toEqual(['A', 'B']))
    })

    it.each([
      ['written', ['first']], ['refused', 'missing'],
    ])('another competition has its own, also when a change of the first is %s only then', async (how, onDisk) => {
      const page = await open()
      const all = await storage.getDirectoryHandle((await storage.init()).root, 'competitions')
      const second = await storage.getDirectoryHandle(all, 'comp-2', { create: true })
      const secondCorridors = await storage.getDirectoryHandle(second, 'corridors', { create: true })
      let release = () => {}
      beforeWrite = () => new Promise((resolve, reject) => { release = how === 'written' ? resolve : () => reject(fullDisk()) })
      await act(async () => { add('first') })
      page.rerender(<Page dir={second} />)
      await waitFor(() => expect(names()).toEqual([]))
      beforeWrite = () => {}
      expect(await stored(() => add('second'))).toBe(true)
      await act(async () => { release() })
      await settle()
      expect(names()).toEqual(['second'])
      expect([api.saveStatus, api.saveProblem]).toEqual(['saved', null])
      expect(await namesOnDisk()).toEqual(onDisk)
      expect(JSON.stringify(await storage.readJSON(secondCorridors, 'variants.json'))).not.toContain('first')
    })

    it('writes nothing once the competition is closed', async () => {
      const page = await openWith(storedVariants(STORED))
      page.rerender(<Page dir={null} />)
      await waitFor(() => expect(api.state).toEqual({ status: 'closed' }))
      beforeWrite = () => { throw new Error('nothing should be written') }
      expect(await act(() => api.restore(STORED))).toBe(false)
      expect(api.hasUnsavedVariants()).toBe(false)
      expect(await act(() => api.flushVariants())).toBe(true)
    })
  })
}
