// Leaving the page and finishing its work, without the page around (2026-12-31).

import { act, renderHook } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { useFinishWork } from '../useFinishWork'
import { useLeaving } from '../useLeaving'

vi.mock('../../usageReports', () => ({ reportLeaveChoice: () => {} }))

describe('leaving', () => {
  // The browser may show the very same page again (back/forward cache). The messages counted
  // before the save that failed were then compared with the newest, and the page stayed.
  it('starts anew on a page that has come back after leaving without saving', async () => {
    let troubles = 0
    const save = vi.fn(async () => false), navigateTo = vi.fn()
    const { result } = renderHook(() => useLeaving({ save, navigateTo, troubles: () => troubles }))
    await act(() => result.current.leaveFor('editor'))
    expect(navigateTo).not.toHaveBeenCalled()
    act(() => result.current.unsavedChoices!.onLeave())
    expect(navigateTo).toHaveBeenCalledTimes(1)

    // Back again. A file was refused, which the user has read, and saving works.
    troubles += 1
    save.mockResolvedValue(true)
    await act(() => result.current.leaveFor('editor'))
    expect(navigateTo).toHaveBeenCalledTimes(2)
  })
})

describe('finishing the work', () => {
  /** The hook over imports that are over at once; `during` runs while the given storing (from 1) takes place. */
  function setUp(during: (storing: number) => void, isSaved = true) {
    let storings = 0
    const saveEverything = vi.fn(async () => {
      storings += 1
      during(storings)
      return isSaved
    })
    const { result } = renderHook(() => useFinishWork({
      whenCourseChanged: async () => {}, isChangingCourse: () => false,
      whenPhotosImported: async () => {}, isImportingPhotos: () => false,
      saveEverything, importsStarted: () => started,
    }))
    let started = 0
    return { finish: result.current.finishAndSave, saveEverything, startImport: () => { started += 1 } }
  }

  // Nothing runs any more when the storing ends, only the count says that a file was there.
  it('stores again when a file came and was finished during the storing', async () => {
    const work = setUp((storing) => { if (storing === 1) work.startImport() })
    expect(await work.finish()).toBe(true)
    expect(work.saveEverything).toHaveBeenCalledTimes(2)
  })
  it('stores once when nothing came', async () => {
    const work = setUp(() => {})
    expect(await work.finish()).toBe(true)
    expect(work.saveEverything).toHaveBeenCalledTimes(1)
  })
  it('does not try for ever when nothing can be stored', async () => {
    const work = setUp(() => work.startImport(), false)
    expect(await work.finish()).toBe(false)
    expect(work.saveEverything).toHaveBeenCalledTimes(1)
  })
})
