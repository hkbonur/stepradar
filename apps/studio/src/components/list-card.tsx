import React from 'react'
import { Button } from './ui'

/**
 * The cards of Today's lists and the replies page (a reply, a comment, a
 * switcher) share their frame: an `article` that can take focus when the card
 * before it leaves (lib/hand-off-focus.ts), ringed like any control.
 */
export const LIST_CARD = 'surface outline-none focus-visible:ring-2 focus-visible:ring-ash'

/** What arrived since the operator last left Today. */
export function NewMark() {
  return <span className="font-medium text-note-blue-deep">New</span>
}

/**
 * A card in its undo window (lib/use-undo-window.ts): one row in its place
 * saying what happened, and Undo, busy once the window ran out and the
 * request is out. It shows only after the operator pressed Skip or Let go in
 * this card, so Undo takes focus as it appears. Takes the card's `ref`, so
 * the card can still hand focus on when it leaves.
 */
export function UndoRow(props: { ref: React.Ref<HTMLElement>; label: string; message: string; busy: boolean; onUndo: () => void }) {
  // The card's ref is passed through untouched; the compiler reads the rest of the props apart from it.
  const { ref, ...row } = props
  const undo = React.useRef<HTMLButtonElement>(null)
  React.useEffect(() => undo.current?.focus(), [])
  return (
    <article ref={ref} tabIndex={-1} aria-label={row.label} className={LIST_CARD}>
      <div className="card-x flex items-center justify-between gap-3 py-3">
        <p role="status" className="text-sm text-graphite">
          {row.message}
        </p>
        <Button ref={undo} size="sm" variant="ghost" busy={row.busy} onClick={row.onUndo}>
          Undo
        </Button>
      </div>
    </article>
  )
}
