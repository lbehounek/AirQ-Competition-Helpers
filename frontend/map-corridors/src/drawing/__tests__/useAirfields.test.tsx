import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { findAirfields } from '@airq/shared-route-network'
import { useAirfields } from '../useAirfields'
import { AIRFIELDS, smallNetwork } from './support/smallNetwork'

afterEach(cleanup)

describe('the airfields for the search', () => {
  it('are read once, with a time of waiting before', async () => {
    const network = smallNetwork()
    network.hold()
    const { result, rerender } = renderHook(() => useAirfields(network.read))
    expect(result.current).toMatchObject({ file: null, failure: null })
    network.release()
    await waitFor(() => expect(result.current.file).toEqual(AIRFIELDS))
    expect(findAirfields(result.current.file!.airfields, 'lhota').map(({ code }) => code)).toEqual(['LKLH'])
    rerender()
    expect(network.read).toHaveBeenCalledTimes(1)
  })
  it.each(['unreachable', 'missing', 'damaged'] as const)('that are %s say so, wait again at a retry, and come', async (failure) => {
    const network = smallNetwork()
    network.breakFiles('airfields', failure)
    const { result } = renderHook(() => useAirfields(network.read))
    await waitFor(() => expect(result.current).toMatchObject({ file: null, failure }))
    network.mend()
    act(() => result.current.retry())
    expect(result.current).toMatchObject({ file: null, failure: null })
    await waitFor(() => expect(result.current.file).toEqual(AIRFIELDS))
  })
  it('come by themselves when the network is back', async () => {
    const network = smallNetwork()
    network.breakFiles('airfields', 'unreachable')
    const { result } = renderHook(() => useAirfields(network.read))
    await waitFor(() => expect(result.current.failure).toBe('unreachable'))
    network.mend()
    act(() => { window.dispatchEvent(new Event('online')) })
    await waitFor(() => expect(result.current.file).toEqual(AIRFIELDS))
  })
})
