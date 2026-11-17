import React from 'react'
import { flushSync } from 'react-dom'
import { errorMessage } from './errors'
import { focusAfterLeaving, handOffFocus } from './hand-off-focus'
import { useUndoWindow } from './use-undo-window'

/** A card's actions: none out, one out, or the last one refused, with why. */
export type CardState<A extends string> = { status: 'idle' } | { status: 'saving'; action: A } | { status: 'error'; message: string }

/**
 * What a list card (a reply, a comment, a switcher, each holding its `card`
 * element's ref) does with its buttons:
 * one request at a time, its refusal shown on the card, and, for an action
 * that takes the card off the list, the page told what happened (`onDone`)
 * while focus moves to the card next to it (lib/hand-off-focus.ts).
 *
 * `later` gives an action the undo window: for a few seconds `leaving` says
 * what happened and the card shows it in its place; `undo` puts the card
 * back, focused; when the window runs out the action is sent, and `leaving`
 * stays until the card leaves the list or the request is refused.
 */
export function useCardActions<A extends string>(
  card: React.RefObject<HTMLElement | null>,
  onDone: (message: string, focusStatus: boolean) => void
) {
  const [state, setState] = React.useState<CardState<A>>({ status: 'idle' })
  const [leaving, setLeaving] = React.useState<string | null>(null)
  const undoWindow = useUndoWindow()
  const run = async (action: A, send: () => Promise<unknown>, done: string | null) => {
    if (state.status === 'saving') return
    // Read before the request: the backend's answer can take the card off the page before the request resolves.
    const after = focusAfterLeaving(card.current)
    setState({ status: 'saving', action })
    try {
      await send()
      setState({ status: 'idle' })
      if (done !== null) onDone(done, handOffFocus(after))
    } catch (caught) {
      setLeaving(null)
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return {
    state,
    leaving,
    busy: (action: A) => state.status === 'saving' && state.action === action,
    run,
    later: (action: A, done: string, send: () => Promise<unknown>) => {
      setLeaving(done)
      undoWindow.start(() => void run(action, send, done))
    },
    undo: () => {
      flushSync(() => {
        undoWindow.undo()
        setLeaving(null)
      })
      card.current?.focus()
    },
    /** New words make a refusal about the old ones stale. */
    clearError: () => {
      if (state.status === 'error') setState({ status: 'idle' })
    },
  }
}
