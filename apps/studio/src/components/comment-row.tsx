import { api } from '@stepradar/convex/_generated/api'
import { handleOf } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { Link } from '@tanstack/react-router'
import { AccountLabel } from './account-mark'
import { LIST_CARD, NewMark, UndoRow } from './list-card'
import { ReplyEditor } from './reply-editor'
import { Button, ClampedText, ErrorLine } from './ui'
import { relativeTime } from '@/lib/format'
import { useCardActions } from '@/lib/use-card-actions'

type WaitingComment = FunctionReturnType<typeof api.private.today.view>['comments']['shown'][number]

/** What the operator reads where no draft waits (core/today.ts `CommentAnswer`). */
const NO_DRAFT: Record<Exclude<WaitingComment['answer']['kind'], 'draft'>, string> = {
  drafting: 'The writer is drafting its answer.',
  replies_off: 'Replies are off for this account, so no answer is drafted: answer it in your own words, or let it go.',
  paused: 'The account is paused, so no answer is drafted: answer it in your own words, or let it go.',
}

/**
 * A comment that waits for its answer, as one card: who answered whom, then
 * the answer drafted for it, posted from the same card as any reply, whose
 * Skip lets the comment go too. Where no draft waits, the comment quoted and
 * Let go, which lets it go after a few seconds that Undo can take back.
 */
export function CommentRow(props: { row: WaitingComment; isNew: boolean; onDone: (message: string, focusStatus: boolean) => void }) {
  const dismiss = useMutation(api.private.comments.dismiss)
  const card = React.useRef<HTMLElement>(null)
  const actions = useCardActions<'dismiss'>(card, props.onDone)
  const { comment, account, answer } = props.row
  const who = handleOf({ platform: account.platform, handle: comment.author.handle })
  const done = `Let ${who}'s comment go.`
  const heading = (
    <Link to="/accounts/$accountId" params={{ accountId: account._id }} className="hover:underline">
      <AccountLabel account={account} />
    </Link>
  )
  // A drafted answer quotes its comment itself, above the editor.
  if (answer.kind === 'draft') {
    return <ReplyEditor reply={answer.reply} place={account} heading={heading} isNew={props.isNew} onDone={props.onDone} />
  }
  if (actions.leaving !== null) {
    return (
      <UndoRow ref={card} label={`Comment from ${who}`} message={actions.leaving} busy={actions.busy('dismiss')} onUndo={actions.undo} />
    )
  }

  return (
    <article ref={card} tabIndex={-1} aria-label={`Comment from ${who}`} className={LIST_CARD}>
      <div className="card-pad space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-x-3 text-xs">
          {heading}
          {props.isNew && <NewMark />}
        </div>
        <div className="rounded-lg bg-paper-warm px-3 py-2">
          <p className="flex flex-wrap items-baseline gap-x-2 text-[11px] text-ash">
            <span className="font-mono text-graphite">{who}</span>
            <span>· {comment.inReplyTo === undefined ? 'Named the account' : 'Answered its post'}</span>
            <a href={comment.url} target="_blank" rel="noreferrer" className="underline decoration-fog hover:text-ink">
              {relativeTime(comment.postedAt)}
              <span className="sr-only">, open the comment</span>
            </a>
          </p>
          <ClampedText text={comment.text} lines={4} more="Show the whole comment" className="mt-1 text-sm text-graphite" />
        </div>
        {actions.state.status === 'error' && <ErrorLine>{actions.state.message}</ErrorLine>}
      </div>
      <div className="card-band flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-ash">{NO_DRAFT[answer.kind]}</p>
        <Button size="sm" variant="ghost" onClick={() => actions.later('dismiss', done, () => dismiss({ commentId: comment._id }))}>
          Let go
          <span className="sr-only"> of {who}'s comment</span>
        </Button>
      </div>
    </article>
  )
}
