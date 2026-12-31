import { useCallback } from 'react'
import { CourseDataError, type AirspaceFile, type ReadCourseData } from '@airq/shared-route-network'
import { readCourseData } from '../courseData'
import { useDataFile, type DataFileState } from '../useDataFile'

/** Airspace older than this is said to be old. Dates of the AIP change every 28 days, the big changes come with the season. */
const MAX_AGE_MONTHS = 6

/** When it did not come the user must know: a map without areas looks like a sky without them. */
export interface AirspaceState extends DataFileState<AirspaceFile> {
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
  const state = useDataFile(read, readAirspace)
  const readLicences = useCallback(async () => new TextDecoder().decode(await read('LICENCES.txt')), [read])
  return { ...state, readLicences }
}
