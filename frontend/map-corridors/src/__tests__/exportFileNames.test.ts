import { describe, expect, it } from 'vitest'
import { kmlFileName, mapPrintFileName } from '../utils/exportFileNames'

describe('names of exported files', () => {
  const now = new Date('2026-05-17T23:30:00Z')

  it('carry the name of the competition', () => {
    expect(kmlFileName('Plzeň 2026')).toBe('corridors-plzen-2026.kml')
    expect(mapPrintFileName('Plzeň 2026', now)).toBe('map-print-plzen-2026-2026-05-17.png')
  })

  it.each([null, '', '???'])('stay as before without a usable name (%s)', (name) => {
    expect(kmlFileName(name)).toBe('corridors_export.kml')
    expect(mapPrintFileName(name, now)).toBe('map-print-2026-05-17.png')
  })
})
