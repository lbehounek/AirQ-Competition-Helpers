import { readAirfields, type AirfieldsFile, type ReadCourseData } from '@airq/shared-route-network'
import { readCourseData } from './courseData'
import { useDataFile, type DataFileState } from './useDataFile'

/**
 * The airfields of the map data, for `findAirfields`. The file is read when the component
 * with this hook appears, so put it where the search is, not where the map is.
 */
export const useAirfields = (read: ReadCourseData = readCourseData): DataFileState<AirfieldsFile> => useDataFile(read, readAirfields)
