import { courseDataReader, type ReadCourseData } from '@airq/shared-route-network'

/**
 * Where the map data and the airspace of this version of the app are. The build fills it
 * in; without it (tests, a build without the data) the files are simply not found.
 */
const DATA_URL = (import.meta.env as { COURSE_DATA_URL?: string }).COURSE_DATA_URL ?? `${import.meta.env.BASE_URL}course-data/none`

/** A reader of the course data under an address. */
export const courseDataFrom = (base: string): ReadCourseData => courseDataReader(base, (url, options) => fetch(url, options))

/** Reads the files of the course data. They hold nothing about the course: only tiles around it are asked for. */
export const readCourseData: ReadCourseData = courseDataFrom(DATA_URL)

/** The full address of the data. In the Windows app `DATA_URL` counts from the page, and a worker would count it from its own file. */
export const courseDataAddress = (): string => new URL(DATA_URL, document.baseURI).href
