// 2026-12-31: the airspace seen while drawing was gone on the photo map.

import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { readAirspaceChoice, storeAirspaceChoice } from '../airspaceChoice/airspaceChoice'
import { useAirspaceChoice } from '../airspaceChoice/useAirspaceChoice'
import { FIRST_GROUPS } from '../drawing/airspace'

beforeEach(() => localStorage.clear())
afterEach(cleanup)

describe('the choice of airspace', () => {
  it('is nothing until somebody asks, then the usual kinds, and it is remembered', () => {
    expect(readAirspaceChoice()).toBeNull()
    const { result } = renderHook(() => useAirspaceChoice())
    expect(result.current[0]).toEqual(FIRST_GROUPS)
    expect(readAirspaceChoice()).toEqual([...FIRST_GROUPS])
  })

  it('is the same for whoever asks next', () => {
    const { result } = renderHook(() => useAirspaceChoice())
    act(() => result.current[1](['forbidden', 'sport']))
    expect(renderHook(() => useAirspaceChoice()).result.current[0]).toEqual(['forbidden', 'sport'])
  })

  // 2027-01-01: prohibited areas could be hidden for good, on both maps.
  it('always has the prohibited areas, also when an older version stored it without them', () => {
    for (const stored of [[], ['sport']]) {
      storeAirspaceChoice(stored)
      expect(renderHook(() => useAirspaceChoice()).result.current[0]).toEqual(['forbidden', ...stored])
    }
    const { result } = renderHook(() => useAirspaceChoice())
    act(() => result.current[1]([]))
    expect(result.current[0]).toEqual(['forbidden'])
    expect(readAirspaceChoice()).toEqual(['forbidden'])
  })

  it('is only the prohibited areas where it waits for a choice, and that is not remembered', () => {
    expect(renderHook(() => useAirspaceChoice({ waitsForChoice: true })).result.current[0]).toEqual(['forbidden'])
    expect(readAirspaceChoice()).toBeNull()
  })

  it('leaves out kinds it does not know and survives a broken record', () => {
    storeAirspaceChoice(['no such kind', FIRST_GROUPS[0]])
    expect(renderHook(() => useAirspaceChoice()).result.current[0]).toEqual([FIRST_GROUPS[0]])
    localStorage.setItem('airq.airspaceGroups', '{')
    expect(readAirspaceChoice()).toBeNull()
  })
})
