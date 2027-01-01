import { useCallback, useEffect, useMemo, useState } from 'react'

/** What can be open over the photo map. `placing` is the crosshair, `pin` a photo not placed yet. */
export type WindowKind = 'photo' | 'point' | 'sign' | 'pin' | 'placing'

interface OpenWindow {
  kind: WindowKind
  id: string
  /** Opened by a row of the photo list, where the user wants to return. */
  isFromList: boolean
}

/** One kind of window, for the part of the app that owns what is in it. */
export interface WindowOf {
  /** What is open of this kind, null for nothing. */
  id: string | null
  /** Open this one instead of whatever is open; null closes it, but never a window of another kind. */
  show: (id: string | null) => void
  /** Close the window of something that is gone. */
  closeFor: (id: string) => void
}

const KINDS: readonly WindowKind[] = ['photo', 'point', 'sign', 'pin', 'placing']

/**
 * The one open window of the photo map. Each kind used to have a state of its own, so the
 * window of a photo and that of a sign lay over the course together, and none of them knew
 * the Esc key (2026-12-31).
 *
 * Every function here is stable: they are props of the memoized map and photo list.
 */
export function useOpenWindow() {
  const [open, setOpen] = useState<OpenWindow | null>(null)

  const showAs = useCallback((kind: WindowKind, id: string | null, isFromList = false) => {
    setOpen((now) => {
      if (id === null) return now?.kind === kind ? null : now
      // The same object keeps React from drawing everything again.
      return now?.kind === kind && now.id === id && now.isFromList === isFromList ? now : { kind, id, isFromList }
    })
  }, [])
  const [actions] = useState(() => new Map(KINDS.map((kind) => [kind, {
    show: (id: string | null) => showAs(kind, id),
    closeFor: (id: string) => setOpen((now) => (now?.kind === kind && now.id === id ? null : now)),
  }])))
  const of = (kind: WindowKind): WindowOf => ({ id: open?.kind === kind ? open.id : null, ...actions.get(kind)! })

  const close = useCallback(() => setOpen(null), [])
  /** A click on the empty map. Not while placing: there the map is what the user moves and taps. */
  const closeByMapClick = useCallback(() => setOpen((now) => (now?.kind === 'placing' ? now : null)), [])
  const openFromList = useCallback((photoMarkerId: string) => showAs('photo', photoMarkerId, true), [showAs])

  const isOpen = open !== null
  useEffect(() => {
    if (!isOpen) return
    // On the window, because the focus is often elsewhere. A dialog over the map keeps its Esc
    // to itself, and a list or a menu that has used the key says so.
    const onKeyDown = (event: KeyboardEvent) => { if (event.key === 'Escape' && !event.defaultPrevented) close() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOpen, close])

  return useMemo(() => ({
    photo: of('photo'), point: of('point'), sign: of('sign'), pin: of('pin'), placing: of('placing'),
    isOpen, isFromList: open?.isFromList ?? false, close, closeByMapClick, openFromList,
    // `of` only reads `open` and `actions`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [open, close, closeByMapClick, openFromList])
}
