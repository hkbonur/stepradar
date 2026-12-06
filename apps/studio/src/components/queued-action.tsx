import React from 'react'
import type { Said } from './list-detail'
import { errorMessage } from '@/lib/errors'

/** A request that changes an account or queues work for an agent (Pause, Listen now, Remove): busy while it is out, then what it did or why it was refused. */
export type QueuedAction<Key extends string> =
  | { status: 'idle' }
  | { status: 'busy'; key: Key }
  | { status: 'done'; message: string }
  | { status: 'error'; message: string }

/** One queued request at a time: busy while it is out, then what it queued or why it was refused. */
export function useQueuedAction<Key extends string>() {
  const [state, setState] = React.useState<QueuedAction<Key>>({ status: 'idle' })
  const run = async (key: Key, request: () => Promise<unknown>, done: string) => {
    if (state.status === 'busy') return
    setState({ status: 'busy', key })
    try {
      await request()
      setState({ status: 'done', message: done })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  const busy = (key: Key) => state.status === 'busy' && state.key === key
  return { state, run, busy }
}

/** A page's one queue of such requests, handed to each part that asks through it. */
export type Queued = ReturnType<typeof useQueuedAction<string>>

/** What the last request did, or why it was refused, as the line under the page's bar says it (list-detail.tsx `SaidLine`). */
export function queuedSaid(state: QueuedAction<string>): Said {
  if (state.status === 'done') return { kind: 'said', message: state.message, failed: false }
  if (state.status === 'error') return { kind: 'said', message: state.message, failed: true }
  return { kind: 'none' }
}
