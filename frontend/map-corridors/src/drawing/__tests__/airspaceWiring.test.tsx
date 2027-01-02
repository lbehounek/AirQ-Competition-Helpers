// That the screen of the drawing really uses what the airspace review of 2027-01-02 asked
// for: the name of a small prohibited area beside it and before the others, and the stronger
// prohibited areas on a dark base map. Each could be unplugged without a unit test noticing.
import { cleanup, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fakeMap, resetFakeMap } from './support/fakeMap'
import { openDrawing, through } from './support/screen'
import { A, airspaceOf, B, C, smallNetwork } from './support/smallNetwork'

vi.mock('../../mapEngine', async () => (await import('./support/fakeMap')).fakeMapEngine)

beforeEach(() => { localStorage.clear(); resetFakeMap() })
afterEach(() => { cleanup(); vi.restoreAllMocks() })

type Names = { features: { properties: { name: string; beside: string; order: number }; geometry: { coordinates: [number, number] } }[] }
const names = () => (fakeMap.sources['airspace-names'] as Names | undefined)?.features ?? []
const layer = (id: string) => document.querySelector(`[data-layer="${id}"]`)

/** The usual areas and a castle of 1.1 km: 12 px on the fake map, which is at zoom 9 and shows 14° to 16° E. */
function withCastle(west: number) {
  const network = smallNetwork(), file = airspaceOf(new Date().toISOString().slice(0, 10))
  const ring = [[west, 50.086], [west + 0.016, 50.086], [west + 0.016, 50.094], [west, 50.094], [west, 50.086]]
  network.files['airspace.json'] = JSON.stringify({ ...file, areas: [...file.areas, { name: 'LKP1 CASTLE', kind: 'P', class: '', from: 'GND', to: '5000 ft', ground: true, ring }] })
  return network
}

describe('the names of the areas on the map of the drawing', () => {
  it('have that of a small prohibited area beside its eastern edge, and first of all', async () => {
    openDrawing({ initial: through([A, B, C]) }, withCastle(15.392))
    await waitFor(() => expect(names().map(({ properties }) => properties.name)).toContain('LKP1 CASTLE'))
    const castle = names().find(({ properties }) => properties.name === 'LKP1 CASTLE')!
    expect(castle.properties).toMatchObject({ beside: 'east', order: 0 })
    expect(castle.geometry.coordinates[0]).toBeCloseTo(15.408, 6)
    // The large restricted area keeps its name inside.
    expect(names().find(({ properties }) => properties.name === 'LKR99 TEST')!.properties.beside).toBe('')
  })

  it('have it to the west of an area at the right edge of the screen, where it would run off the map', async () => {
    openDrawing({ initial: through([A, B, C]) }, withCastle(15.93))
    await waitFor(() => expect(names().map(({ properties }) => properties.name)).toContain('LKP1 CASTLE'))
    const castle = names().find(({ properties }) => properties.name === 'LKP1 CASTLE')!
    expect(castle.properties.beside).toBe('west')
    expect(castle.geometry.coordinates[0]).toBeCloseTo(15.93, 6)
  })
})

describe('the prohibited areas on the map of the drawing', () => {
  it('are drawn stronger on a picture from above', async () => {
    openDrawing({ initial: through([A, B, C]), mapStyleId: 'esri-satellite' })
    await waitFor(() => expect(layer('airspace-prohibited')).not.toBeNull())
    expect(layer('airspace-prohibited-veil')).not.toBeNull()
  })

  it('stay as calm as they were on a light map', async () => {
    openDrawing({ initial: through([A, B, C]), mapStyleId: 'esri-streets' })
    await waitFor(() => expect(layer('airspace-prohibited')).not.toBeNull())
    expect(layer('airspace-prohibited-veil')).toBeNull()
  })
})
