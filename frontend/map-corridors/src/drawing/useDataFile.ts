import { useCallback, useEffect, useState } from 'react'
import { CourseDataError, type CourseDataFailure, type ReadCourseData } from '@airq/shared-route-network'

/** A file of the map data on its way: neither `file` nor `failure` means that it is being read. */
export interface DataFileState<T> {
  file: T | null
  /** Why there is no file. The user must know: data that did not come look like a place without anything. */
  failure: CourseDataFailure | null
  retry: () => void
}

/**
 * One whole file of the map data. Read when the component appears, and again by `retry` or
 * when the network is back. `load` makes the file from `read` or rejects with a
 * `CourseDataError`; both have to stay the same function between two renders.
 */
export function useDataFile<T>(read: ReadCourseData, load: (read: ReadCourseData) => Promise<T>): DataFileState<T> {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<Pick<DataFileState<T>, 'file' | 'failure'>>({ file: null, failure: null })
  const retry = useCallback(() => {
    // The failure is over, so that the wait is seen again.
    setState(({ file }) => ({ file, failure: null }))
    setAttempt((count) => count + 1)
  }, [])
  useEffect(() => {
    let isCurrent = true
    load(read).then(
      (file) => { if (isCurrent) setState({ file, failure: null }) },
      (error: unknown) => {
        if (isCurrent) setState(({ file }) => ({ file, failure: file ? null : error instanceof CourseDataError ? error.failure : 'damaged' }))
      },
    )
    return () => { isCurrent = false }
  }, [read, load, attempt])
  const { failure } = state
  useEffect(() => {
    if (!failure) return
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [failure, retry])
  return { ...state, retry }
}
