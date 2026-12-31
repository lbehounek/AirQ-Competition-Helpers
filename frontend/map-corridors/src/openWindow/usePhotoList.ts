import { useCallback, useState } from 'react'
import { useLowScreen, useSmallScreen } from '../components/deviceShape'

/**
 * Whether the photo list is open. Beside or over a wide map it is, until the user folds it.
 * On an upright phone it covers the map, so it starts folded, and it closes to show a photo.
 */
export function usePhotoList() {
  const isLow = useLowScreen()
  const covers = useSmallScreen() && !isLow
  const [isOpenBeside, setOpenBeside] = useState(true)
  const [isOpenOver, setOpenOver] = useState(false)
  const setOpen = useCallback((isOpen: boolean) => (covers ? setOpenOver : setOpenBeside)(isOpen), [covers])
  /** Out of the way of the map, where the list covers it. */
  const makeRoom = useCallback(() => setOpenOver(false), [])
  /** Back to the list from a photo that was opened by its row. */
  const comeBack = useCallback(() => setOpenOver(true), [])
  return { isOpen: covers ? isOpenOver : isOpenBeside, setOpen, makeRoom, comeBack }
}
