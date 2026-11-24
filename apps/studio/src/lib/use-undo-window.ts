import React from 'react'

/** How long a let-go or a skip waits for Undo before it is sent. */
const UNDO_MS = 6_000

type Pending = { timer: number; send: () => void }

/** Sends what waits, once: the timer ran out, or the card is leaving the page. */
function sendNow(pending: React.RefObject<Pending | null>) {
  const current = pending.current
  if (current === null) return
  pending.current = null
  window.clearTimeout(current.timer)
  current.send()
}

/**
 * An action that waits a few seconds for Undo before it is sent: Skip and Let
 * go sit beside the action that matters, so a slip of the finger must cost
 * nothing. Leaving the page sends it at once, since the operator already
 * chose it; a closed tab sends nothing, which leaves the item where it was.
 * What the card says meanwhile is the caller's (lib/use-card-actions.ts).
 */
export function useUndoWindow(): { start: (send: () => void) => void; undo: () => void } {
  const pending = React.useRef<Pending | null>(null)
  React.useEffect(() => () => sendNow(pending), [])
  return {
    start: (send) => {
      // One action waits at a time: a second one sends the first at once, since the operator moved on from it.
      sendNow(pending)
      pending.current = { send, timer: window.setTimeout(() => sendNow(pending), UNDO_MS) }
    },
    undo: () => {
      const current = pending.current
      if (current === null) return
      pending.current = null
      window.clearTimeout(current.timer)
    },
  }
}
