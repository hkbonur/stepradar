import { api } from '@stepradar/convex/_generated/api'
import { handleOf, placeLabel } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import { placeOfItem } from './inbox-list'
import { MetaLine, OpenTitle, type ItemActions, type Open } from './open-item-parts'
import { DraftEditor, useDraftText } from './open-reply'
import { Button, ClampedText } from './ui'
import { relativeTime } from '@/lib/format'

/** The open item's comment (components/open-item.tsx): the comment quoted, then its answer as a draft, or why none waits. */

type OpenCommentData = Extract<Open, { kind: 'comment' }>

/** Why no answer waits for a comment, and what the operator can do. */
const NO_ANSWER: Record<Exclude<OpenCommentData['answer']['kind'], 'draft'>, string> = {
  drafting: 'The writer is drafting its answer; it shows here once the judge has read it.',
  replies_off: 'Replies are off for this account, so no answer is drafted: answer it in your own words, or let it go.',
  paused: 'The account is paused, so no answer is drafted: answer it in your own words, or let it go.',
}

/** Someone's comment under one of the operator's items, quoted, then its drafted answer, or why none waits. */
export function OpenComment(props: { open: OpenCommentData; titleId: string; actions: ItemActions }) {
  const { comment, account, answer } = props.open
  const letGo = useMutation(api.private.comments.letGo)
  const who = handleOf({ platform: account.platform, handle: comment.author.handle })
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <MetaLine
          parts={[placeOfItem({ account, community: comment.community ?? null }), `under your item`, relativeTime(comment.postedAt)]}
          href={comment.url}
          site={placeLabel(account)}
        />
        <OpenTitle id={props.titleId}>{who} answered you</OpenTitle>
      </div>
      <blockquote className="rounded-xl bg-paper-warm px-4 py-3">
        <ClampedText text={comment.text} more="Show the whole comment" className="text-sm text-graphite" />
      </blockquote>
      {answer.kind === 'draft' ? (
        <AnswerEditor answer={answer} account={account} author={who} actions={props.actions} />
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <p className="min-w-0 flex-1 basis-64 text-[13px] text-graphite">{NO_ANSWER[answer.kind]}</p>
          <Button variant="ghost" onClick={() => props.actions.later(`Let ${who}'s comment go.`, () => letGo({ commentId: comment._id }))}>
            Let it go
            <span className="sr-only"> {who}'s comment</span>
          </Button>
        </div>
      )}
    </>
  )
}

/** A comment's drafted answer in the draft editor, its text kept in this browser like a reply's. */
function AnswerEditor(props: {
  answer: Extract<OpenCommentData['answer'], { kind: 'draft' }>
  account: OpenCommentData['account']
  author: string
  actions: ItemActions
}) {
  const text = useDraftText(props.answer.reply)
  return (
    <DraftEditor draft={props.answer} text={text} account={props.account} author={props.author} answersComment actions={props.actions} />
  )
}
