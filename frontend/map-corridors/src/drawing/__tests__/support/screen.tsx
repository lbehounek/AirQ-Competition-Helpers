import { configure, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { vi } from 'vitest'
import { DISCIPLINE_CONFIGS } from '@airq/shared-route-core'
import { EMPTY_DRAWING, type CourseDrawing, type LngLat, type SettledDrawing } from '@airq/shared-route-network'
import { I18nProvider } from '../../../contexts/I18nContext'
import DrawingScreen from '../../DrawingScreen'
import type { DrawingModeProps } from '../../types'
import { smallNetwork, type SmallNetwork } from './smallNetwork'

// The machine that runs the tests is often busy; 15 s were not enough for a search then (2027-01-01).
// Waiting ends with what is waited for, so a long limit costs nothing while things work.
configure({ asyncUtilTimeout: 60_000 })
vi.setConfig({ testTimeout: 240_000 })

/** Open the drawing over a small network. */
export function openDrawing(props: Partial<DrawingModeProps> = {}, network: SmallNetwork = smallNetwork()) {
  const calls = {
    onDraft: vi.fn<(drawing: CourseDrawing) => unknown>(), onApply: vi.fn<(drawing: SettledDrawing) => unknown>(), onClose: vi.fn(), reload: vi.fn(),
  }
  const view = render(
    <I18nProvider><DrawingScreen initial={EMPTY_DRAWING} photos={[]} discipline="rally" ulClass="B" corridorConfig={DISCIPLINE_CONFIGS.rally} readData={network.read} {...calls} {...props} /></I18nProvider>,
  )
  return { ...calls, ...view, network, latest: () => calls.onDraft.mock.lastCall![0] }
}

/** A drawing through places, straight unless a leg says otherwise. */
export function through(places: readonly LngLat[], legs: Partial<Record<number, Partial<CourseDrawing['legs'][number]>>> = {}): CourseDrawing {
  return {
    ...EMPTY_DRAWING,
    points: places.map((at, i) => ({ id: `p${i}`, at })),
    legs: places.slice(1).map((to, i) => ({ along: 'straight', state: 'done', scenic: false, line: [places[i], to], ...legs[i] }) as CourseDrawing['legs'][number]),
  }
}

export const button = (name: string | RegExp) => screen.getByRole('button', { name })
export const press = (name: string | RegExp) => fireEvent.click(button(name))
/** The head of a leg or of a point in the list. */
export const row = (name: string) => within(screen.getByRole('list')).getAllByRole('button').find((one) => one.hasAttribute('aria-expanded') && one.textContent!.startsWith(name))!
export const rows = () => within(screen.getByRole('list')).getAllByRole('button').filter((one) => one.hasAttribute('aria-expanded')).map((one) => one.textContent!)
/** What the screen reader was told last. */
export const said = () => screen.getAllByRole('status').at(-1)!.textContent
/** Wait for the ways of the selected leg. */
export const offered = async (name: RegExp) => waitFor(() => button(name))
