import { describe, expect, it } from 'vitest'
import { filedWaypointIndex, waypointLabels } from '../src/setSplit/filedWaypoint'

const ROUTE = ['SP', 'TP 1', 'TP 2', 'TP 4', 'TP 12', 'FP']
/** The waypoint a photo name is filed under, as a name; null when it says none. */
const filed = (photo: string, route: string[] = ROUTE): string | null => {
  const index = filedWaypointIndex(photo, route)
  return index === null ? null : route[index]
}

describe('filedWaypointIndex (turning-point photos by name, 2026-12-29)', () => {
  it.each([
    ['sp.JPG', 'SP'], ['fp', 'FP'], ['tp4', 'TP 4'], ['TP 4', 'TP 4'], ['TP4 (2).jpg', 'TP 4'],
    ['TP-4.jpeg', 'TP 4'], ['tp_04.png', 'TP 4'], ['  Tp 4  .jpg', 'TP 4'], ['TP12.jpg', 'TP 12'],
    ['TP4 (2) (1).JPG', 'TP 4'], ['TP4.JPG.jpg', 'TP 4'],
    ['TP 4 - kostel.jpg', 'TP 4'], ['tp4 křižovatka (2).jpg', 'TP 4'], ['TP4 - Copy.jpg', 'TP 4'], ['FP letiště.jpg', 'FP'],
  ])('%s is filed under %s', (photo, waypoint) => {
    expect(filed(photo)).toBe(waypoint)
  })

  it.each([
    'DSC_0123.JPG', 'IMG_4.jpg', '4.jpg', '', '.jpg', '20260905_101112.jpg', 'DSC_TP4.jpg', 'foto TP4.jpg',
    // A point this route does not have.
    'TP3.jpg', 'TP40.jpg', 'T4.jpg', 'CP 4.jpg', 'SP1.jpg',
    // More than one reading.
    'TP4-5.jpg', 'TP4_2.jpg', 'TP4 2.jpg', 'TP4a.jpg', 'TP4 b.jpg', 'TP 1 nebo TP 2.jpg', 'SP a FP.jpg', 'TP4 DSC_0123.JPG', 'TP 1-2.jpg',
    // Words that only start like a point.
    'spojka.jpg', 'FPV.jpg', 'tperice4.jpg',
  ])('%s says no point', (photo) => {
    expect(filed(photo)).toBeNull()
  })

  it('uses the names of the route, whatever they are', () => {
    expect(filed('cp13.jpg', ['SP', 'CP 12', 'CP 13', 'FP'])).toBe('CP 13')
    expect(filed('t4.jpg', ['SP', 'T4', 'FP'])).toBe('T4')
    // The editor's own "TP" labels do not make it a CP; the user is asked instead.
    expect(filed('tp13.jpg', ['SP', 'CP 13', 'FP'])).toBeNull()
  })

  it('a waypoint with a description needs only its point, unless two share it', () => {
    expect(filed('tp6.jpg', ['TP 6 (scenic)', 'TP 7'])).toBe('TP 6 (scenic)')
    const lettered = ['CP 1 A', 'CP 1 B']
    expect(filed('cp 1 b.jpg', lettered)).toBe('CP 1 B')
    expect(filed('cp1.jpg', lettered)).toBeNull()
    expect(filed('cp 1 c.jpg', ['CP 1 A'])).toBeNull()
  })

  it('a name two waypoints share says nothing', () => {
    expect(filed('tp4.jpg', ['TP 4', 'TP4'])).toBeNull()
  })
})

describe('waypointLabels (the label each point should be printed with, 2026-12-30)', () => {
  it.each<[string, string[], (string | undefined)[]]>([
    ['the names of the points', ['SP', 'TP 1', 'TP-02 (scenic)', 'tp4', 'FP'], ['SP', 'TP1', 'TP2', 'TP4', 'FP']],
    ['a route without any TP: the numbers of CP', ['SP', 'CP 1', 'CP_02', 'FP'], ['SP', 'TP1', 'TP2', 'FP']],
    // The importer leaves out a point it does not know: START, or CP 3 typed as OT 3.
    ['a CP route without its start does not shift', ['CP 1', 'CP 2', 'FP'], ['TP1', 'TP2', 'FP']],
    ['nor one with a gap', ['SP', 'CP 1', 'CP 2', 'CP 4', 'FP'], ['SP', 'TP1', 'TP2', 'TP4', 'FP']],
    ['other names say nothing', ['Start', 'Bridge', 'End'], [undefined, undefined, undefined]],
    // The right sheet prints CP 3 as TP4 here; asking about it was the bug (review of 2026-12-30).
    ['two CP points of one number end the numbering', ['SP', 'CP 1', 'CP 2 A', 'CP 2 B', 'CP 3', 'FP'], ['SP', 'TP1', undefined, undefined, undefined, 'FP']],
    ['two TP points of one number do not', ['SP', 'TP 1 A', 'TP 1 B', 'TP 2', 'FP'], ['SP', undefined, undefined, 'TP2', 'FP']],
    ['a point of another kind does not shift those behind it', ['SP', 'TP 1', 'CP 1', 'TP 2', 'FP'], ['SP', 'TP1', undefined, 'TP2', 'FP']],
    ['no route', [], []],
  ])('%s', (_name, route, labels) => {
    expect(waypointLabels(route)).toEqual(labels)
  })
})
