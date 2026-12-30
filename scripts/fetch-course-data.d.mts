// Types for the one TypeScript file that uses the script: map-corridors/courseDataPlugin.ts.

export interface CourseDataManifest {
  version: string
  /** Day of the map data and of the airspace. */
  network: string
  airspace: string
  archive: string
  sha256: string
  bytes: number
  files: number
}
export const DATA_DIR: string
export class CourseDataProblem extends Error {}
export function isDataFile(name: string): boolean
export function readManifest(file?: string): CourseDataManifest | null
export function publishedManifest(manifest?: CourseDataManifest | null): CourseDataManifest
export function directoryProblems(dir: string, manifest: CourseDataManifest): string[]
