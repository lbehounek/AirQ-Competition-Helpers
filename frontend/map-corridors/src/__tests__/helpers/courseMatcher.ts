// Turns a course file into the photo matcher the way the app does, for tests that
// check it on real course files.

import { existsSync, readdirSync, readFileSync } from 'fs'
import { basename, join } from 'path'
import type { GeoJSON } from 'geojson'
import { parseTextToGeoJSON } from '../../parsers/detect'
import { computeRoute } from '../../routeImport/prepareRoute'
import { corridorConfig, type Discipline } from '../../corridors/preciseCorridor'
import { buildCourseMatcher, type CourseMatcher } from '../../corridors/courseMatcher'
import type { ComputedRoute } from '../../hooks/useCorridorSessionOPFS'

const FIXTURES = join(__dirname, '..', 'fixtures')
const REPO = join(__dirname, '..', '..', '..', '..', '..')

/** Every course file of the repository, one path per file name (some are stored twice). */
export function courseFiles(): string[] {
  const byName = new Map<string, string>()
  for (const dir of [FIXTURES, REPO, join(REPO, 'doc')]) {
    if (!existsSync(dir)) continue
    for (const file of readdirSync(dir)) {
      if (/\.(kml|gpx)$/i.test(file) && !byName.has(file)) byName.set(file, join(dir, file))
    }
  }
  return [...byName.values()]
}

export type Course = CourseMatcher & { route: ComputedRoute }

/** Build a course from its parsed file, as the app does after an import. */
export function buildCourse(geojson: GeoJSON, discipline: Discipline = 'rally', use1NmAfterSp = false): Course {
  const rules = corridorConfig(discipline, use1NmAfterSp)
  const { route } = computeRoute(geojson, rules)
  return { route, ...buildCourseMatcher(route, rules) }
}

/** The parsed content of one course file. */
export const readCourseFile = (path: string): GeoJSON => parseTextToGeoJSON(readFileSync(path, 'utf-8'), basename(path))

/** Read and build one course file. */
export const loadCourse = (path: string, discipline: Discipline = 'rally'): Course =>
  buildCourse(readCourseFile(path), discipline)

export const fixture = (name: string): string => join(FIXTURES, name)
