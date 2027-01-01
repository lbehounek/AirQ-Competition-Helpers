import { chooseWay, EMPTY_DRAWING, appendPoint, type Along, type CourseDrawing, type DrawnLeg, type LngLat } from '../../src/index.ts'

/** Places of an uneven course around Pardubice; no two legs have the same length or direction. */
export const PLACES: LngLat[] = [[15.0961, 50.0156], [14.9733, 49.9764], [14.8652, 49.868], [14.9353, 49.7285], [15.1518, 49.6312], [15.1084, 49.799]]

/** A course drawn from scratch through the first `count` places, with ids a, b, c… */
export const drawn = (count: number): CourseDrawing =>
  PLACES.slice(0, count).reduce((drawing, at, i) => appendPoint(drawing, { id: 'abcdef'[i], at }), EMPTY_DRAWING)

/** A course from a file: points with names of their own, straight legs taken over from it. */
export function named(...names: string[]): CourseDrawing {
  const points = names.map((name, i) => ({ id: `f${i}`, name, at: [15 + i * 0.13, 49.7 + ((i * 7) % 5) * 0.06] as LngLat }))
  return { ...EMPTY_DRAWING, points, legs: points.slice(1).map(({ at }, i): DrawnLeg => ({ along: 'own', state: 'done', scenic: false, line: [points[i].at, at] })) }
}

/** A bent way for leg `leg`: 2 km aside in the first third and 1 km on the other side in the second. */
export function bent(drawing: CourseDrawing, leg: number): LngLat[] {
  const [ax, ay] = drawing.points[leg].at, [bx, by] = drawing.points[leg + 1].at
  return [[ax, ay], [ax + (bx - ax) * 0.3 + 0.011, ay + (by - ay) * 0.3 + 0.017], [ax + (bx - ax) * 0.7 - 0.004, ay + (by - ay) * 0.7 - 0.009], [bx, by]]
}
export const along = (drawing: CourseDrawing, leg: number, what: Along): CourseDrawing => chooseWay(drawing, leg, { along: what, points: bent(drawing, leg) })

/** Every way in which a drawing contradicts itself, empty for a sound one. */
export function contradictions({ points, legs }: CourseDrawing): string[] {
  const same = (a: LngLat, b: LngLat) => a[0] === b[0] && a[1] === b[1]
  return [
    ...(legs.length === Math.max(points.length - 1, 0) ? [] : [`${legs.length} legs of ${points.length} points`]),
    ...(new Set(points.map(({ id }) => id)).size === points.length ? [] : ['an id twice']),
    ...legs.flatMap(({ line, state, scenic, along: what }, i) => [
      ...(line.length >= 2 && same(line[0], points[i].at) && same(line[line.length - 1], points[i + 1].at) ? [] : [`leg ${i} misses its points`]),
      ...(state === 'lost' && scenic ? [`leg ${i} is lost and scenic`] : []),
      ...(state !== 'done' && (line.length !== 2 || String(what) === 'straight') ? [`leg ${i} is open with a way`] : []),
    ]),
  ]
}
