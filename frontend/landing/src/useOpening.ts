import { useState } from 'react'

/**
 * Which competition of a list is being opened, so that its row shows the wait and
 * no other one can be started. Both lists use it; on the web a click showed nothing
 * until the new competition was there (2026-12-29).
 */
export function useOpening(onOpen: (id: string) => Promise<unknown>) {
  const [openingId, setOpeningId] = useState<string | null>(null)
  const open = async (id: string) => {
    setOpeningId(id)
    await onOpen(id)
    setOpeningId(null)
  }
  return { openingId, open }
}
