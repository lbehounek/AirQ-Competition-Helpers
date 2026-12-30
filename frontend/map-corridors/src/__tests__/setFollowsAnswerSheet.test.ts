// The sheet a track photo is sent to must be the sheet of the leg it is printed
// with. Both were worked out separately, and near the break they differed: on a
// 150 m grid around RF_RED.kml, over all breaks, 378 photos were printed "from" a
// turning point of one sheet and sent to the other (review, 2026-12-29).

import { describe, expect, it } from 'vitest'
import { basename } from 'path'
import { buildMapPicks } from '../handoff/mapPicksWriter'
import { listRouteTpOptions, type PhotoMarker } from '@airq/shared-route-core'
import { buildCourse, courseFiles, readCourseFile } from '../../../shared-route-core/__tests__/support/courseMatcher'
import { samplesAlongCourse } from '../../../shared-route-core/__tests__/support/courseSamples'

/** Points beside the track, in metres to the east and north: on it, inside a corridor, and outside. */
const OFFSETS_M = [-450, -250, -100, 0, 100, 250, 450]
const METRES_PER_DEGREE = 111_195

describe('a track photo goes to the sheet of its leg on the answer sheet (2026-12-29)', () => {
  for (const file of courseFiles()) {
    it(`${basename(file)}: no photo differs, whichever turning point starts set 2`, () => {
      const source = readCourseFile(file)
      const markers = (samples: ReturnType<typeof samplesAlongCourse>): PhotoMarker[] => samples.flatMap(s =>
        OFFSETS_M.map((offset, i): PhotoMarker => {
          const id = `${s.id}-${i}`
          // Diagonally, so that the points lie beside a leg of any direction.
          const lat = s.lat + (offset * (i % 2 ? 1 : -1)) / METRES_PER_DEGREE
          const lng = s.lng + offset / (METRES_PER_DEGREE * Math.cos((s.lat * Math.PI) / 180))
          return { id, photoId: id, name: `${id}.jpg`, flag: 'pick-track', lng, lat }
        }))

      for (const use1NmAfterSp of [false, true]) {
        const course = buildCourse(source, 'rally', use1NmAfterSp)
        const photos = markers(samplesAlongCourse(course, 700))
        const trackMatchById = course.match(photos)
        const names = course.waypoints.map(w => w.name)
        const breaks = listRouteTpOptions(course.waypoints).map(o => o.name)
        expect(breaks.length).toBeGreaterThan(3)
        for (const breakWaypointName of breaks) {
          const picks = buildMapPicks(photos, { waypoints: course.waypoints, breakWaypointName, trackMatchById })
          const differ = picks.filter(pick => {
            const leg = names.indexOf(trackMatchById[pick.photoId]!.startName)
            return pick.set !== (leg < names.indexOf(breakWaypointName) ? 'set1' : 'set2')
          })
          expect(differ, `set 2 starts at ${breakWaypointName}`).toEqual([])
        }
      }
    })
  }
})
