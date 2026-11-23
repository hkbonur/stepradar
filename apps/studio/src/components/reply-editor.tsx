import { api } from '@stepradar/convex/_generated/api'
import {
  REPLY_ORIGIN_LABELS,
  parsePostedLink,
  replyProblems,
  REACH_LABELS,
  handleOf,
  type Platform,
  type PlatformPlace,
  PLATFORM_DRAFT_SHAPES,
  REPLY_LIMITS,
  platformLength,
  type DraftShape,
  communityLabel,
  SKIP_WHYS,
  SKIP_WHY_LABELS,
  type SkipWhy,
} from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { CharacterCounter } from './character-counter'
import { PostedLinkField } from './posted-link-field'
import { LIST_CARD, NewMark, UndoRow } from './list-card'
import { Button, ClampedText, ErrorLine, ExternalLinkButton, Textarea } from './ui'
import { formatCount, relativeTime } from '@/lib/format'
import { useKeptText } from '@/lib/use-kept-text'
import { useCardActions } from '@/lib/use-card-actions'
import { errorMessage } from '@/lib/errors'
import { studioKey } from '@/lib/studio-key'

/**
 * A reply draft as the replies page and Today show it: the thread it
 * answers, quoted, and the editor the operator posts it from (ADR 0004), or
 * submits it from on Reddit (ADR 0009).
 */

/** A waiting reply as the backend lists it (core/replies.ts `replyRowsOf`): the row, and whether it asks for its link. */
export type ReplyRow = NonNullable<FunctionReturnType<typeof api.private.replies.list>>['waiting'][number]

/** Who a reply answers, as the page names them: the author's handle, or the thread where the link named nobody. */
export function answering(thread: ReplyRow['thread'], platform: Platform): string {
  return thread.author === null ? 'the thread' : handleOf({ platform, handle: thread.author.handle })
}

/**
 * The thread a reply answers, quoted: who wrote it and its reach, where it
 * came from, when it was posted, and a link to it on its platform; what
 * nothing read (a pasted thread's author or time) is left out, and so is a
 * reach of nothing. Its text is clamped to four lines with Show the whole
 * thread, so the draft under it stays in view; a title that only repeats the
 * text's start (a pasted thread or a comment, titled by their first words) is
 * left out.
 */
export function ThreadQuote(props: { reply: Pick<ReplyRow, 'thread' | 'origin'>; platform: Platform }) {
  const thread = props.reply.thread
  const title = thread.title !== null && !thread.text.startsWith(thread.title) ? thread.title : null
  return (
    <div className="rounded-lg bg-paper-warm px-3 py-2">
      <p className="flex flex-wrap items-baseline gap-x-2 text-[11px] text-ash">
        {thread.author && <span className="font-medium text-graphite">{thread.author.name}</span>}
        {thread.author && <span className="font-mono">{handleOf({ platform: props.platform, handle: thread.author.handle })}</span>}
        {thread.community && <span>{communityLabel(props.platform, thread.community)}</span>}
        {thread.reach !== null && thread.reach > 0 && (
          <span>
            <span className="tabular">{formatCount(thread.reach)}</span> {REACH_LABELS[props.platform]}
          </span>
        )}
        <span>· {REPLY_ORIGIN_LABELS[props.reply.origin]}</span>
        <a href={thread.url} target="_blank" rel="noreferrer" className="underline decoration-fog hover:text-ink hover:decoration-ink">
          {thread.postedAt === null ? 'Open thread' : relativeTime(thread.postedAt)}
          {thread.postedAt !== null && <span className="sr-only">, open the thread</span>}
        </a>
      </p>
      {title !== null && <h3 className="mt-1 text-sm font-medium">{title}</h3>}
      <ClampedText text={thread.text} lines={4} more="Show the whole thread" className="mt-1 text-sm text-graphite" />
    </div>
  )
}

/** What the draft field is called on each platform's shape (shared `PLATFORM_DRAFT_SHAPES`). */
const SHAPE_LABELS: Record<DraftShape, (author: string) => string> = {
  text: (author) => `Reply to ${author}`,
  rewrite: (author) => `Reply to ${author}, to say in your own words`,
  points: (author) => `Talking points for your comment to ${author}`,
}

/** Why the draft has its shape, under the field: one line, since every card on Today repeats it. */
const SHAPE_HINTS: Record<DraftShape, string> = {
  text: 'Ready to post as it stands, or edited.',
  rewrite:
    'Subreddits and forums remove text that reads machine-written: post it in your own words, then put what you posted in the box above.',
  points: 'Hacker News removes generated comments: write yours from these points, then put what you posted in the box above.',
}

/** A limit at most this long can be met by a reply, so its counter shows from the first character; a longer one shows only near it. */
const COUNTED_FROM_START = 1_250

/** How near a long limit a draft must come before its counter shows. */
const COUNTER_NEAR = 0.8

/**
 * A draft the operator posts by hand, as one card: the thread it answers, the
 * draft in its platform's shape in an editable field counted by the
 * platform's rule, its problems as the operator types, then a band of actions:
 * Open thread and Copy (each stamps when the draft was opened), the link to it
 * once posted, I posted it, which records the words as they stand (ADR 0004),
 * and Skip, which asks why (what the classifier learns from, ADR 0008) on a
 * found or pasted thread and passes on it after a few seconds that Undo can
 * take back.
 * The operator's edits are kept in the browser until the draft goes out or is
 * passed on. When the card leaves the list, focus moves to the card next to
 * it (`onDone`'s second argument asks the page's status line to take it when
 * none is left).
 */
export function ReplyEditor(props: {
  reply: ReplyRow
  place: PlatformPlace
  /** One line above the thread: whose it is, or who answered whom. */
  heading?: React.ReactNode
  /** Written since the operator last left Today; never on the replies page, which keeps no visit. */
  isNew: boolean
  onDone: (message: string, focusStatus: boolean) => void
}) {
  const platform = props.place.platform
  const markPosted = useMutation(api.private.replies.markPosted)
  const skip = useMutation(api.private.replies.skip)
  // Where the account posts through the extension (ADR 0009), Submit posts the draft as edited; I posted it stays for a hand post.
  const posting = useQuery(api.private.posting.states, { accountId: props.reply.accountId })
  const submits = posting?.submits === true
  const [text, setText, forgetText] = useKeptText(`reply-text:${props.reply._id}`, props.reply.text)
  const [url, setUrl, forgetUrl] = useKeptText(`reply-link:${props.reply._id}`, '')
  const card = React.useRef<HTMLElement>(null)
  const actions = useCardActions<'posted' | 'skip'>(card, props.onDone)
  const [copied, setCopied] = React.useState(false)
  const [askingWhy, setAskingWhy] = React.useState(false)
  const id = React.useId()
  const labelId = `${id}-label`
  const counterId = `${id}-counter`
  const problemsId = `${id}-problems`
  const hintId = `${id}-hint`
  // The operator may name the sponsor in a reply they post themselves; the backend checks the same rules again.
  const problems = replyProblems(text, platform)
  const linkInvalid = parsePostedLink(props.place, url).kind === 'invalid'
  const shape = PLATFORM_DRAFT_SHAPES[platform]
  const length = platformLength(text, platform)
  const limit = REPLY_LIMITS[platform]
  const counted = limit <= COUNTED_FROM_START || length >= limit * COUNTER_NEAR
  const opened = useMutation(api.private.replies.opened)
  const stampOpened = () => void opened({ replyId: props.reply._id })
  const copy = async () => {
    await navigator.clipboard.writeText(text)
    setCopied(true)
    stampOpened()
  }
  const author = answering(props.reply.thread, platform)
  // The edits are kept until the draft goes out or is passed on.
  const forget = () => {
    forgetText()
    forgetUrl()
  }
  // Passing on a comment's answer lets the comment go with it (shared COMMENT_STATUS_OF_ANSWER); it needs no reason.
  const answersComment = props.reply.origin === 'comment' || props.reply.origin === 'mention'
  const skipped = answersComment ? `Let ${author}'s comment go.` : `Skipped ${author}'s post.`
  const skipFor = (why: SkipWhy | undefined) => {
    setAskingWhy(false)
    actions.later('skip', skipped, () => skip({ replyId: props.reply._id, why }).then(forget))
  }
  if (actions.leaving !== null) {
    return <UndoRow ref={card} label={`Reply to ${author}`} message={actions.leaving} busy={actions.busy('skip')} onUndo={actions.undo} />
  }

  return (
    <article ref={card} tabIndex={-1} aria-labelledby={labelId} className={LIST_CARD}>
      <div className="card-pad space-y-3">
        <ReplyMeta heading={props.heading} isNew={props.isNew} openedAt={props.reply.openedAt} />
        <ThreadQuote reply={props.reply} platform={platform} />
        <div className="grid gap-1.5">
          <div className="flex items-center justify-between gap-3">
            <label id={labelId} htmlFor={id} className="text-xs font-medium text-graphite">
              {SHAPE_LABELS[shape](author)}
              {props.reply.operatorAsked && <span className="font-normal text-ash"> · you asked for this one</span>}
            </label>
            {counted && <CharacterCounter id={counterId} length={length} limit={limit} />}
          </div>
          <Textarea
            id={id}
            value={text}
            aria-describedby={`${hintId} ${counted ? `${counterId} ` : ''}${problemsId}`}
            aria-invalid={problems.length > 0 || actions.state.status === 'error'}
            onChange={(event) => {
              setText(event.target.value)
              setCopied(false)
              actions.clearError()
            }}
          />
          {/* What the judge found the draft adds to its thread, or its doubt about a reply the operator asked for. */}
          {props.reply.judgeNote && (
            <p className="text-xs text-graphite">
              <span className="font-medium">The judge:</span> {props.reply.judgeNote}
            </p>
          )}
          <p id={hintId} className="text-xs text-ash">
            {SHAPE_HINTS[shape]}
          </p>
          <ul id={problemsId} aria-live="polite" className="space-y-0.5 text-xs text-signal-red-deep empty:hidden">
            {problems.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </div>
        {actions.state.status === 'error' && <ErrorLine>{actions.state.message}</ErrorLine>}
      </div>
      {/* The actions, on their own band: open and copy at the left, then say it went out. */}
      <div className="card-band space-y-2">
        {/* Opened two days ago and not found (shared asksForLink): the link is how the comments under it are read. */}
        {props.reply.asksForLink && (
          <p className="text-xs text-ash">Posted it already? Paste its link and say so, so the comments under it come back.</p>
        )}
        <div className="flex flex-wrap items-start gap-2">
          <ExternalLinkButton href={props.reply.thread.url} size="sm" variant="ghost" onClick={stampOpened}>
            Open thread
            <span className="sr-only"> {author} wrote</span>
            <ArrowSquareOutIcon aria-hidden size={12} />
          </ExternalLinkButton>
          {/* Talking points are for writing from, not for pasting. */}
          {shape !== 'points' && (
            <Button size="sm" variant="outline" onClick={() => void copy()}>
              {copied ? 'Copied' : 'Copy'}
              <span className="sr-only"> your reply to {author}</span>
            </Button>
          )}
          <PostedLinkField
            place={props.place}
            label={`Link to your reply to ${author}`}
            showLabel={false}
            value={url}
            onChange={setUrl}
            placeholder="Link to your reply (optional)"
            compact
            className="min-w-56 flex-1"
          />
          {submits && (
            <PostToReddit
              replyId={props.reply._id}
              text={text}
              author={author}
              disabled={problems.length > 0}
              state={posting.posting[props.reply._id]}
              onPosted={forget}
            />
          )}
          <Button
            size="sm"
            variant={submits ? 'outline' : 'primary'}
            busy={actions.busy('posted')}
            disabled={problems.length > 0 || linkInvalid}
            onClick={() =>
              void actions.run(
                'posted',
                () => markPosted({ replyId: props.reply._id, text, url }).then(forget),
                `Marked your reply to ${author} posted.`
              )
            }
          >
            I posted it
            <span className="sr-only">: your reply to {author}</span>
          </Button>
          {/* Set apart from I posted it, and taken back by Undo for a few seconds, since a slip here passes on a judged draft. */}
          <Button
            size="sm"
            variant="ghost"
            className="sm:ml-2"
            aria-expanded={answersComment ? undefined : askingWhy}
            onClick={() => (answersComment ? skipFor(undefined) : setAskingWhy((asking) => !asking))}
          >
            Skip
            <span className="sr-only">
              {' '}
              {author}'s {answersComment ? 'comment' : 'post'}
            </span>
          </Button>
        </div>
        {askingWhy && <SkipWhyPicker question={`Why skip ${author}'s post?`} onPick={skipFor} onCancel={() => setAskingWhy(false)} />}
      </div>
    </article>
  )
}

type PostingState = NonNullable<FunctionReturnType<typeof api.private.posting.states>>['posting'][string]

/** Why Submit did not post, if it did not: this click's refusal first, else the extension's last failure. */
function failureOf(state: SubmitState, posting: PostingState | undefined): string | null {
  if (state.status === 'error') return state.message
  if (posting?.kind === 'failed') return `Could not post: ${posting.error}`
  return null
}

/** Submit's own state in this card: idle, sending the click, or refused with why. */
type SubmitState = { status: 'idle' } | { status: 'sending' } | { status: 'error'; message: string }

/**
 * Submit (ADR 0009, decision 5): the extension posts the draft as edited.
 * It shows Posting… until the extension answers, when the draft leaves the
 * list as posted, and why when Reddit refused it, so it can be pressed again.
 */
function PostToReddit(props: {
  replyId: ReplyRow['_id']
  text: string
  author: string
  disabled: boolean
  state: PostingState | undefined
  onPosted: () => void
}) {
  const claim = useMutation(api.private.posting.claimStudioKey)
  const submit = useMutation(api.private.posting.submit)
  const [state, setState] = React.useState<SubmitState>({ status: 'idle' })
  const send = async () => {
    setState({ status: 'sending' })
    const key = await studioKey(claim)
    if (key.kind === 'elsewhere') {
      setState({
        status: 'error',
        message:
          'This browser does not hold the studio key, so it cannot post. Use the browser that first opened the studio, or run `npx convex run internal/posting:resetStudioKey` and reload.',
      })
      return
    }
    try {
      await submit({ replyId: props.replyId, text: props.text, key: key.key })
      props.onPosted()
      setState({ status: 'idle' })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  const posting = props.state?.kind === 'posting'
  const failed = failureOf(state, props.state)
  return (
    <>
      <Button
        size="sm"
        variant="primary"
        busy={state.status === 'sending' || posting}
        disabled={props.disabled}
        onClick={() => void send()}
      >
        {posting ? 'Posting…' : 'Post to Reddit'}
        <span className="sr-only">: your reply to {props.author}</span>
      </Button>
      {failed !== null && (
        <div className="basis-full">
          <ErrorLine>{failed}</ErrorLine>
        </div>
      )}
    </>
  )
}

/**
 * Why the operator passes on a found or pasted thread: one press each, the
 * first focused, and Keep it to close the question. Not a customer teaches
 * the classifier; the others only say why.
 */
export function SkipWhyPicker(props: { question: string; onPick: (why: SkipWhy) => void; onCancel: () => void }) {
  const id = React.useId()
  return (
    <div role="group" aria-labelledby={id} className="flex flex-wrap items-center gap-2">
      <span id={id} className="text-xs text-graphite">
        {props.question}
      </span>
      {SKIP_WHYS.map((why, index) => (
        // The first reason takes focus, so the keyboard answers where Skip was pressed.
        // oxlint-disable-next-line jsx-a11y/no-autofocus
        <Button key={why} size="sm" variant="outline" autoFocus={index === 0} onClick={() => props.onPick(why)}>
          {SKIP_WHY_LABELS[why]}
        </Button>
      ))}
      <Button size="sm" variant="ghost" onClick={props.onCancel}>
        Keep it
      </Button>
    </div>
  )
}

/**
 * The line above the thread: whose card it is (the heading), and at the
 * right whether it is new since the operator last left Today and when its
 * thread was opened or its draft copied, so a second look knows what it
 * already read.
 */
function ReplyMeta(props: { heading: React.ReactNode; isNew: boolean; openedAt: number | undefined }) {
  if (props.heading === undefined && !props.isNew && props.openedAt === undefined) return null
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-xs">
      {props.heading ?? <span />}
      <span className="flex items-center gap-2 text-ash">
        {props.isNew && <NewMark />}
        {props.openedAt !== undefined && <span>Opened {relativeTime(props.openedAt)}</span>}
      </span>
    </div>
  )
}
