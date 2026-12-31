import { useCallback, useState } from 'react'
import { useShortScreen } from '../components/deviceShape'

/**
 * Whether the photos without GPS are unfolded over the map. The answer is stored with the
 * competition, except on a low screen: there they would cover half of the map, so
 * they begin folded, and what is done about it there says nothing about other screens.
 */
export function useTrayOpen(stored: boolean, store: (isOpen: boolean) => void): { isOpen: boolean; toggle: () => void } {
  const isShort = useShortScreen()
  const [isOpenShort, setOpenShort] = useState(false)
  const toggle = useCallback(() => {
    if (isShort) setOpenShort((isOpen) => !isOpen)
    else store(!stored)
  }, [isShort, stored, store])
  return { isOpen: isShort ? isOpenShort : stored, toggle }
}
