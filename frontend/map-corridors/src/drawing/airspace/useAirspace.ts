import { useCallback, useEffect, useState } from 'react'
import { CourseDataError, type AirspaceFile, type CourseDataFailure, type ReadCourseData } from '@airq/shared-route-network'
import { readCourseData } from '../courseData'

/** Airspace older than this is said to be old. Dates of the AIP change every 28 days, the big changes come with the season. */
const MAX_AGE_MONTHS = 6

export interface AirspaceState {
  file: AirspaceFile | null
  /** Why there is no file. The user must know: a map without areas looks like a sky without them. */
  failure: CourseDataFailure | null
  retry: () => void
  /** The licences of the map data, as they came with them. */
  readLicences: () => Promise<string>
}

/** Whether airspace of this day is too old to be shown without a warning. */
export function isOldAirspace(day: string, now = new Date()): boolean {
  const limit = new Date(day)
  limit.setUTCMonth(limit.getUTCMonth() + MAX_AGE_MONTHS)
  // Also a day that cannot be read: nobody knows how old such data are.
  return !(limit >= now)
}

/** The airspace file, or a `CourseDataError`. Another format, or a file without areas, is a damaged one. */
async function readAirspace(read: ReadCourseData): Promise<AirspaceFile> {
  const path = 'airspace.json'
  const content = await read(path)
  try {
    const file = JSON.parse(new TextDecoder().decode(content)) as AirspaceFile
    if (file?.format === 1 && Array.isArray(file.areas) && file.areas.length) return file
  } catch { /* the same as another format */ }
  throw new CourseDataError('damaged', path)
}

/** The areas of the country. Read once when the component appears, and again by `retry` or when the network is back. */
export function useAirspace(read: ReadCourseData = readCourseData): AirspaceState {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<Pick<AirspaceState, 'file' | 'failure'>>({ file: null, failure: null })
  const retry = useCallback(() => {
    // The failure is over, so that the wait is seen again.
    setState(({ file }) => ({ file, failure: null }))
    setAttempt((count) => count + 1)
  }, [])
  const readLicences = useCallback(async () => new TextDecoder().decode(await read('LICENCES.txt')), [read])
  useEffect(() => {
    let isCurrent = true
    readAirspace(read).then(
      (file) => { if (isCurrent) setState({ file, failure: null }) },
      (error: unknown) => {
        if (isCurrent) setState(({ file }) => ({ file, failure: file ? null : error instanceof CourseDataError ? error.failure : 'damaged' }))
      },
    )
    return () => { isCurrent = false }
  }, [read, attempt])
  const { failure } = state
  useEffect(() => {
    if (!failure) return
    window.addEventListener('online', retry)
    return () => window.removeEventListener('online', retry)
  }, [failure, retry])
  return { ...state, retry, readLicences }
}
