import type { GeoJSON } from 'geojson'
import { declaredLegs } from '@airq/shared-route-network'

/**
 * The credits to print with a course, each once, in the order of the file. They are read
 * from the course itself, so they survive an export, a new import and a project file.
 *
 * Also from a declaration that does not count (declaredCourse.ts): the lines are in the
 * course all the same, and their licence asks for the credit.
 */
export const creditsOf = (course: GeoJSON | null | undefined): string[] =>
  course ? [...new Set(declaredLegs(course).flatMap(({ source }) => source ?? []))] : []
