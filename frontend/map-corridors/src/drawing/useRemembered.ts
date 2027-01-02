import { useCallback, useState } from 'react'

/** A value this browser remembers, null when it has none or keeps nothing (private windows). */
export function recall(key: string): string | null {
  try {
    return window.localStorage.getItem(key)
  } catch {
    return null
  }
}

/** Remember a value for the next time, or forget it (null). What cannot be stored is not worth a message. */
export function remember(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key)
    else window.localStorage.setItem(key, value)
  } catch { /* a full or forbidden storage: it is a convenience only */ }
}

/**
 * State which this browser keeps under `key`. `read` makes it from what is stored, and must
 * cope with anything. Under another key it is another value, read at once: the speed of a
 * rally must not go on as km/h when the competition turns out to be of ultralights.
 */
export function useRemembered<T extends string | number | boolean | null>(key: string, read: (stored: string | null) => T): [T, (value: T) => void] {
  const [kept, setKept] = useState(() => ({ key, value: read(recall(key)) }))
  const now = kept.key === key ? kept : { key, value: read(recall(key)) }
  if (now !== kept) setKept(now)
  const change = useCallback((next: T) => {
    setKept({ key, value: next })
    remember(key, next === null ? null : String(next))
  }, [key])
  return [now.value, change]
}
