// The drawing with the variants of a competition stored in memory, through the real hook.
import { act, render, waitFor } from '@testing-library/react'
import { vi } from 'vitest'
import type { CourseDrawing } from '@airq/shared-route-network'
import type { CourseVariant, CourseVariants } from '@airq/shared-project-file/variants'
import type { SafeReadStorage } from '@airq/shared-storage'
import { BACKENDS, type Backend } from '../../../../../shared-project-file/__tests__/support/backends'
import { I18nProvider } from '../../../contexts/I18nContext'
import type { CourseVariantsStore } from '../../../hooks/useCourseVariants'
import type { DrawingModeProps } from '../../types'
import { Page } from './Page'

export const variant = (id: string, name: string, drawing: CourseDrawing, savedAt: string | null = '2027-01-01T10:00:00.000Z'): CourseVariant => ({ id, name, savedAt, drawing })

let backend: Backend | null = null
/** After each test. */
export function closeDisk(): void { backend?.dispose(); backend = null }

interface Options extends Partial<DrawingModeProps> {
  /** What the file of the variants holds; anything, also nonsense. Variants get the version of the file. Missing for no file. */
  stored?: object
  /** Runs before every read and write of the file; may wait or throw. */
  before?: (what: 'readJSONResult' | 'writeJSON') => unknown
}

/** Open the drawing and wait until the variants are loaded, unless `before` holds them. */
export async function openWithVariants({ stored, before, ...props }: Options = {}) {
  backend = BACKENDS[0].create()
  const { root } = await backend.storage.init()
  const competitionDir = await backend.storage.getDirectoryHandle(root, 'comp-1', { create: true })
  const corridors = await backend.storage.getDirectoryHandle(competitionDir, 'corridors', { create: true })
  if (stored !== undefined) await backend.storage.writeJSON(corridors, 'variants.json', { version: 1, ...stored })
  const hooks = { before }
  const storage = new Proxy(backend.storage, {
    get(target, key) {
      const value: unknown = Reflect.get(target, key, target)
      if (typeof value !== 'function') return value
      return async (...args: unknown[]) => {
        if (key === 'writeJSON' || key === 'readJSONResult') await hooks.before?.(key)
        return value.apply(target, args)
      }
    },
  }) as SafeReadStorage
  const calls = { onDraft: vi.fn<(drawing: CourseDrawing) => unknown>(), onApply: vi.fn(), onClose: vi.fn(), reload: vi.fn(), onSaveToFile: vi.fn() }
  const api: { current: CourseVariantsStore | null } = { current: null }
  const view = render(<I18nProvider><Page storage={storage} dir={competitionDir} onStore={(store) => { api.current = store }} {...calls} {...props} /></I18nProvider>)
  if (!before) await waitFor(() => { if (/closed|loading/.test(api.current!.state.status)) throw new Error('loading') })
  return {
    ...calls, ...view, hooks,
    variants: () => api.current!.getVariants()!,
    names: () => api.current!.getVariants()!.variants.map(({ name }) => name),
    open: () => { const { variants, open } = api.current!.getVariants()!; return variants.find(({ id }) => id === open)?.name ?? null },
    /** What is in the file once everything is written. */
    onDisk: async (): Promise<CourseVariants> => { await act(async () => { await api.current!.flushVariants() }); return backend!.storage.readJSON(corridors, 'variants.json') as Promise<CourseVariants> },
  }
}
