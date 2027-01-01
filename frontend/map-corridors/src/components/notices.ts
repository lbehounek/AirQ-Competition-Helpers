import type { ReactNode } from 'react'

/** One message over or above a map. */
export interface Notice {
  id: string
  severity: 'success' | 'info' | 'warning' | 'error'
  /** The message in one sentence, for where there is no room for `node`. */
  text: string
  /** The icon beside `text`; without it that of the severity. */
  icon?: ReactNode
  /** Something is being waited for. The user has to see that before anything else. */
  isWait?: boolean
  /** The whole message with its buttons. */
  node: ReactNode
}

const WEIGHT = { error: 0, warning: 1, info: 2, success: 2 }

/** The notices with the most important first; equal ones stay in their order. */
export const byWeight = (notices: readonly Notice[]): Notice[] => {
  const rank = ({ isWait, severity }: Notice) => (isWait ? -1 : WEIGHT[severity])
  return [...notices].sort((a, b) => rank(a) - rank(b))
}

/** Where a part deep inside a map puts its notice, so that all of them end in one stack. */
export interface NoticeBoard {
  /** Put up the notice under this id, or take it down with null. */
  put: (id: string, notice: Notice | null) => void
  get: () => readonly Notice[]
  subscribe: (listener: () => void) => () => void
}

/** An empty board. It is no React state: only the stack that shows the notices is drawn again, not the map. */
export function createNoticeBoard(): NoticeBoard {
  let notices: readonly Notice[] = []
  const listeners = new Set<() => void>()
  return {
    put: (id, notice) => {
      const others = notices.filter((one) => one.id !== id)
      if (!notice && others.length === notices.length) return
      notices = notice ? [...others, notice] : others
      listeners.forEach((listener) => listener())
    },
    get: () => notices,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    },
  }
}
