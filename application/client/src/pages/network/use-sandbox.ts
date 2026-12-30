import { useCallback, useRef, useState } from 'react'
import type { MutableRefObject } from 'react'

export type Sandbox =
  | { kind: 'challenge'; startedAt?: number; solvedMs?: number; key: string; name: string; story: string; goals: string[] }
  | { kind: 'shared'; name: string; note?: string }

/**
 * A borrowed network on the canvas (a ticket or a shared link). While one is open nothing may write the canvas
 * over the user's own network, so every save path reads `ref`, and the own network is put back on leave.
 */
export function useSandbox<Snapshot>(ref: MutableRefObject<Sandbox | null>, take: () => Snapshot, restore: (snapshot: Snapshot) => void) {
  const [sandbox, setSandbox] = useState<Sandbox | null>(null)
  const own = useRef<Snapshot | null>(null)

  const set = useCallback((next: Sandbox | null) => {
    ref.current = next
    setSandbox(next)
  }, [ref])

  const enter = useCallback(
    (next: Sandbox) => {
      if (!ref.current) own.current = take()
      set(next)
    },
    [ref, take, set],
  )
  const leave = useCallback(() => {
    if (!ref.current) return
    set(null)
    if (own.current) restore(own.current)
  }, [ref, restore, set])
  /** The borrowed network becomes the user's own. */
  const keep = useCallback(() => set(null), [set])

  return { sandbox, enter, leave, keep }
}
