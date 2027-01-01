import { useCallback, useLayoutEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useLowPhone, useLowScreen, useSmallScreen } from '../components/deviceShape'
import type { SheetHeight } from '../components/sheet/sheetHeight'
import { useSheet } from '../components/sheet/useSheet'

/**
 * Whether the photo list is open. Beside or over a wide map it is, until the user folds it.
 * On an upright phone it is a `sheet` under the map: folded to one line at first, and it
 * folds to show a photo. An open list of a phone has the photos without GPS too (`hasNoGps`), so
 * they need no window of their own over the map. `onRoom`: see components/sheet/useSheet.ts.
 */
export function usePhotoList(onRoom?: () => void) {
  const isLow = useLowScreen(), isLowPhone = useLowPhone()
  const isSheet = useSmallScreen() && !isLow
  const sheet = useSheet({ onRoom }), { height, setHeight } = sheet
  const [isOpenBeside, setOpenBeside] = useState(true)
  const now = useRef<SheetHeight>(height), before = useRef<SheetHeight>('half')
  useLayoutEffect(() => { now.current = height })

  /** Out of the way of the map. It has its new size when this returns, so it can be moved at once. */
  const makeRoom = useCallback(() => {
    if (now.current === 'summary') return
    before.current = now.current
    flushSync(() => setHeight('summary'))
  }, [setHeight])
  /** Back to the list from a photo that was opened by its row, as high as it was. */
  const comeBack = useCallback(() => setHeight(before.current), [setHeight])
  return {
    sheet: isSheet ? sheet : null, hasNoGps: isSheet || (isLowPhone && isOpenBeside),
    isOpen: isSheet ? !sheet.isFolded : isOpenBeside, setOpen: setOpenBeside, makeRoom, comeBack,
  }
}
