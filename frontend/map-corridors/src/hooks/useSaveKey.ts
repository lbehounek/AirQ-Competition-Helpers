import { useEffect, useRef } from 'react'
import { saveKey } from '../utils/saveKey'

/**
 * Ctrl+S anywhere on the page while `isOn`, also in a field. The window of the browser for
 * saving a web page never opens: the file it makes holds nothing of the competition.
 */
export function useSaveKey(isOn: boolean, onSave: () => unknown): void {
  const latest = useRef(onSave)
  useEffect(() => { latest.current = onSave })
  useEffect(() => {
    if (!isOn) return
    const onKeyDown = (event: KeyboardEvent) => {
      if (!saveKey(event)) return
      event.preventDefault()
      // A key held down asks once.
      if (!event.repeat) latest.current()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isOn])
}
