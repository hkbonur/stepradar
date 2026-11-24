import { api } from '@stepradar/convex/_generated/api'
import {
  REACH_LABELS,
  REPLY_LIMITS,
  SWITCHER_MESSAGE_LIMIT,
  handleOf,
  parsePostedLink,
  placeLabel,
  replyLength,
  replyProblems,
  type SkipWhy,
} from '@stepradar/shared'
import { ArrowLeftIcon, ArrowSquareOutIcon } from '@phosphor-icons/react'
import { Link } from '@tanstack/react-router'
import { useAction, useMutation } from 'convex/react'
import type { FunctionArgs, FunctionReturnType } from 'convex/server'
import React from 'react'
import { CharacterCounter } from './character-counter'
import { placeOfItem } from './inbox-list'
import { PostedLinkField } from './posted-link-field'
import { PostToReddit, SkipWhyPicker, answering } from './reply-actions'
import { Button, ClampedText, ErrorLine, ExternalLinkButton, Skeleton, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'
import { formatCount, relativeTime } from '@/lib/format'
import type { InboxItem } from '@/lib/use-inbox'
import { useKeptText } from '@/lib/use-kept-text'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'

/**
 * The open item, beside the list (DESIGN.md, Inbox): one reply draft, a
 * comment with its drafted answer, or a switcher, whole, with what the
 * operator does with it. Each action says what it did through the page
 * (`ItemActions`), and one that takes the item off the list opens the next.
 */

/** What the page does with an action's outcome: says it, and opens the next item when this one leaves the list. */
export interface ItemActions {
  /** It went through: say so, and when `leaves`, open the next item. */
  done: (message: string, leaves: boolean) => void
  /** It waits a few seconds for Undo: the item leaves the list now, and is sent once the window runs out. */
  later: (message: string, send: () => Promise<unknown>) => void
}

/** The item query moves its clock an hour at a time: only whether a draft asks for its link reads it. */
const ITEM_STEP_MS = 3_600_000

type Open = NonNullable<FunctionReturnType<typeof api.private.inbox.item>>
type OpenDraft = Extract<Open, { kind: 'reply' }>

type ItemRef = FunctionArgs<typeof api.private.inbox.item>['item']

/** Which item the open pane reads, by its kind and id. */
function refOf(item: InboxItem): ItemRef {
  switch (item.kind) {
    case 'reply':
      return { kind: 'reply', id: item.id }
    case 'comment':
      return { kind: 'comment', id: item.id }
    case 'switcher':
      return { kind: 'switcher', id: item.id }
  }
}

/**
 * The item as the backend reads it whole (core/inbox.ts `inboxItem`). Mounted
 * once per item (the page keys it by id), so nothing typed into one item's
 * draft reaches another's. Its title takes focus when the page opened it
 * after an action, so the keyboard carries on from there.
 */
export function OpenItem(props: { item: InboxItem; focus: boolean; actions: ItemActions }) {
  const now = useNow(ITEM_STEP_MS)
  const open = useStableQuery(api.private.inbox.item, { item: refOf(props.item), now: Math.floor(now / ITEM_STEP_MS) * ITEM_STEP_MS })
  const titleId = `${props.item.id}-title`
  const loaded = open !== undefined && open !== null
  React.useEffect(() => {
    if (props.focus && loaded) document.getElementById(titleId)?.focus()
  }, [props.focus, loaded, titleId])
  if (open === undefined) return <OpenSkeleton />
  if (open === null) return <p className="text-ash">This no longer waits on you.</p>
  return (
    <article aria-labelledby={titleId} className="flex flex-col gap-5">
      <BackToList />
      {open.kind === 'reply' && <OpenReply open={open} titleId={titleId} actions={props.actions} />}
      {open.kind === 'comment' && <OpenComment open={open} titleId={titleId} actions={props.actions} />}
      {open.kind === 'switcher' && <OpenSwitcher open={open} titleId={titleId} actions={props.actions} />}
    </article>
  )
}

/** On a narrow screen the open item takes the page: the way back to the list. */
function BackToList() {
  return (
    <Link
      to="/"
      search={(prev) => ({ ...prev, item: undefined })}
      className="inline-flex items-center gap-1.5 self-start rounded-md text-sm text-graphite outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ash lg:hidden"
    >
      <ArrowLeftIcon aria-hidden size={14} />
      Everything that waits
    </Link>
  )
}

function OpenSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-4">
      <Skeleton className="h-3 w-2/3" />
      <Skeleton className="h-6 w-4/5" />
      <Skeleton className="h-48 rounded-xl" />
    </div>
  )
}

/** The title of the open item: the page's second heading, focusable so the page can hand focus to it. */
function OpenTitle(props: { id: string; children: React.ReactNode }) {
  return (
    <h2 id={props.id} tabIndex={-1} className="text-[1.1875rem] leading-snug font-semibold tracking-[-0.01em] text-balance outline-none">
      {props.children}
    </h2>
  )
}

/** The line above the title: where, who and when, then a link to it on its site. */
function MetaLine(props: { parts: (string | null)[]; href: string; site: string; onOpen?: () => void }) {
  return (
    <p className="flex flex-wrap items-baseline gap-x-1.5 text-xs text-ash">
      {props.parts
        .filter((part) => part !== null)
        .map((part) => (
          <span key={part}>{part} ·</span>
        ))}
      <a
        href={props.href}
        target="_blank"
        rel="noreferrer"
        onClick={props.onOpen}
        className="inline-flex items-center gap-1 text-graphite underline decoration-fog underline-offset-2 hover:text-ink hover:decoration-ink"
      >
        Open on {props.site}
        <ArrowSquareOutIcon aria-hidden size={12} />
      </a>
    </p>
  )
}

/** One sentence someone read before the operator: the judge's, or what a switcher is stuck on. */
function Said(props: { who: string; children: React.ReactNode }) {
  return (
    <p className="text-[13px] text-graphite">
      <span className="font-semibold">{props.who}</span> {props.children}
    </p>
  )
}

/** A reply draft to a found thread: the thread's line and title, the judge's sentence, the draft, and the thread folded under it. */
function OpenReply(props: { open: OpenDraft; titleId: string; actions: ItemActions }) {
  const { reply, account } = props.open
  const thread = reply.thread
  const opened = useMutation(api.private.replies.opened)
  const author = answering(thread, account.platform)
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <MetaLine
          parts={[
            placeOfItem({ account, community: thread.community }),
            thread.author === null ? null : `asked by ${author}`,
            thread.postedAt === null ? null : relativeTime(thread.postedAt),
            thread.reach === null || thread.reach === 0 ? null : `${formatCount(thread.reach)} ${REACH_LABELS[account.platform]}`,
          ]}
          href={thread.url}
          site={placeLabel(account)}
          onOpen={() => void opened({ replyId: reply._id })}
        />
        <OpenTitle id={props.titleId}>{thread.title ?? firstWords(thread.text)}</OpenTitle>
        {reply.judgeNote !== undefined && <Said who="The judge:">{reply.judgeNote}</Said>}
      </div>
      <DraftEditor draft={props.open} account={account} author={author} answersComment={false} actions={props.actions} />
      <ThreadDetails thread={thread} author={author} />
    </>
  )
}

/** A thread's first words, as a title where it has none. */
function firstWords(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > 90 ? `${flat.slice(0, 89)}…` : flat
}

/** The thread a reply joins, folded: what was asked, whole. */
function ThreadDetails(props: { thread: OpenDraft['reply']['thread']; author: string }) {
  return (
    <details className="group rounded-xl border border-mist bg-paper">
      <summary className="flex cursor-pointer list-none items-baseline gap-2 rounded-xl px-4 py-3 font-medium outline-none select-none hover:bg-paper-tint focus-visible:ring-2 focus-visible:ring-ash [&::-webkit-details-marker]:hidden">
        The thread <span className="text-xs font-normal text-ash">· what {props.author} wrote</span>
      </summary>
      <div className="border-t border-mist px-4 py-3 text-[13px] leading-relaxed whitespace-pre-line text-graphite">
        {props.thread.title !== null && <p className="mb-2 font-medium text-ink">{props.thread.title}</p>}
        {props.thread.text}
      </div>
    </details>
  )
}

/** How near its platform's long limit a draft must come before its counter shows. */
const COUNTER_NEAR = 0.8

type DraftState = { status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }

/**
 * The draft, to edit and send: on Reddit, Post to Reddit posts it as edited
 * (ADR 0009); elsewhere the operator posts it and says so, with its link if
 * they have it. Copy puts it on the clipboard; Skip asks why on a found
 * thread, and on a comment's answer lets the comment go with it. The edits
 * are kept in this browser until it goes out or is passed on.
 */
function DraftEditor(props: {
  draft: Pick<OpenDraft, 'reply' | 'post'>
  account: OpenDraft['account']
  author: string
  answersComment: boolean
  actions: ItemActions
}) {
  const { reply, post } = props.draft
  const platform = props.account.platform
  const markPosted = useMutation(api.private.replies.markPosted)
  const skip = useMutation(api.private.replies.skip)
  const opened = useMutation(api.private.replies.opened)
  const [text, setText, forgetText] = useKeptText(`reply-text:${reply._id}`, reply.text)
  const [url, setUrl, forgetUrl] = useKeptText(`reply-link:${reply._id}`, '')
  const [copied, setCopied] = React.useState(false)
  const [askingWhy, setAskingWhy] = React.useState(false)
  const [state, setState] = React.useState<DraftState>({ status: 'idle' })
  const id = React.useId()
  const problems = replyProblems(text, platform)
  const length = replyLength(text)
  const limit = REPLY_LIMITS[platform]
  const counted = length >= limit * COUNTER_NEAR
  const linkInvalid = parsePostedLink(props.account, url).kind === 'invalid'
  const forget = () => {
    forgetText()
    forgetUrl()
  }
  const copy = () => {
    void navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      void opened({ replyId: reply._id })
    })
  }
  const skipFor = (why: SkipWhy | undefined) => {
    setAskingWhy(false)
    const message = props.answersComment ? `Let ${props.author}'s comment go.` : `Skipped ${props.author}'s post.`
    props.actions.later(message, () => skip({ replyId: reply._id, why }).then(forget))
  }
  const posted = () => {
    setState({ status: 'saving' })
    markPosted({ replyId: reply._id, text, url }).then(
      () => {
        forget()
        props.actions.done(`Marked your reply to ${props.author} posted.`, true)
      },
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 text-[13px]">
          <label htmlFor={id} className="font-medium">
            {props.answersComment ? 'Your answer' : 'Your reply'}, as {handleOf(props.account)}
            {reply.operatorAsked && <span className="font-normal text-ash"> · you asked for this one</span>}
          </label>
          {counted ? (
            <CharacterCounter id={`${id}-counter`} length={length} limit={limit} />
          ) : (
            <span id={`${id}-hint`} className="text-xs text-ash">
              Rewrite it in your words if you like
            </span>
          )}
        </div>
        <Textarea
          id={id}
          value={text}
          rows={8}
          aria-describedby={`${counted ? `${id}-counter` : `${id}-hint`} ${id}-problems`}
          aria-invalid={problems.length > 0}
          className="min-h-40 bg-paper text-sm leading-[1.55] [border-color:var(--color-fog)] focus:[border-color:var(--color-ash)]"
          onChange={(event) => {
            setText(event.target.value)
            setCopied(false)
            if (state.status === 'error') setState({ status: 'idle' })
          }}
        />
        <ul id={`${id}-problems`} aria-live="polite" className="space-y-0.5 text-xs text-signal-red-deep empty:hidden">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      </div>
      {reply.asksForLink && post.kind === 'by_hand' && (
        <p className="text-xs text-ash">Posted it already? Paste its link and say so, so the comments under it come back.</p>
      )}
      {post.kind === 'by_hand' && (
        <PostedLinkField
          place={props.account}
          label={`Link to your reply to ${props.author}`}
          showLabel={false}
          value={url}
          onChange={setUrl}
          placeholder="Link to your reply, once posted (optional)"
          className="max-w-md"
        />
      )}
      <div className="flex flex-wrap items-center gap-2">
        {post.kind === 'submit' ? (
          <PostToReddit
            size="md"
            replyId={reply._id}
            text={text}
            author={props.author}
            disabled={problems.length > 0}
            state={post.state ?? undefined}
            onPosted={() => {
              forget()
              props.actions.done(`Sent your reply to ${props.author}: the extension posts it as you approved it.`, true)
            }}
          />
        ) : (
          <Button variant="primary" busy={state.status === 'saving'} disabled={problems.length > 0 || linkInvalid} onClick={posted}>
            I posted it
            <span className="sr-only">: your reply to {props.author}</span>
          </Button>
        )}
        <Button onClick={copy}>
          {copied ? 'Copied' : 'Copy'}
          <span className="sr-only"> your reply to {props.author}</span>
        </Button>
        <Button
          variant="ghost"
          aria-expanded={props.answersComment ? undefined : askingWhy}
          onClick={() => (props.answersComment ? skipFor(undefined) : setAskingWhy((asking) => !asking))}
        >
          {props.answersComment ? 'Let it go' : 'Skip…'}
          <span className="sr-only">
            {' '}
            {props.author}'s {props.answersComment ? 'comment' : 'post'}
          </span>
        </Button>
        <span className="text-xs text-ash">
          {post.kind === 'submit'
            ? `Posts exactly this text from ${handleOf(props.account)}.`
            : `Post it yourself on ${placeLabel(props.account)}, then say so here.`}
        </span>
      </div>
      {askingWhy && <SkipWhyPicker question={`Why skip ${props.author}'s post?`} onPick={skipFor} onCancel={() => setAskingWhy(false)} />}
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}

type OpenCommentData = Extract<Open, { kind: 'comment' }>

/** Why no answer waits for a comment, and what the operator can do. */
const NO_ANSWER: Record<Exclude<OpenCommentData['answer']['kind'], 'draft'>, string> = {
  drafting: 'The writer is drafting its answer; it shows here once the judge has read it.',
  replies_off: 'Replies are off for this account, so no answer is drafted: answer it in your own words, or let it go.',
  paused: 'The account is paused, so no answer is drafted: answer it in your own words, or let it go.',
}

/** Someone's comment under one of the operator's items, quoted, then its drafted answer, or why none waits. */
function OpenComment(props: { open: OpenCommentData; titleId: string; actions: ItemActions }) {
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
        <ClampedText text={comment.text} lines={6} more="Show the whole comment" className="text-sm text-graphite" />
      </blockquote>
      {answer.kind === 'draft' ? (
        <DraftEditor draft={answer} account={account} author={who} answersComment actions={props.actions} />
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

type OpenSwitcherData = Extract<Open, { kind: 'switcher' }>

type SwitcherState = { status: 'idle' } | { status: 'saving'; action: 'contacted' | 'draft' } | { status: 'error'; message: string }

/**
 * Someone stuck with a competitor (ADR 0007): what they are stuck on, their
 * post, and their page, where the operator writes to them by hand. The writer
 * drafts a message only when asked; Contacted and Let go take them off the
 * list.
 */
function OpenSwitcher(props: { open: OpenSwitcherData; titleId: string; actions: ItemActions }) {
  const { switcher, account, who, profileUrl } = props.open
  const contacted = useMutation(api.private.switchers.contacted)
  const letGo = useMutation(api.private.switchers.letGo)
  const draftMessage = useAction(api.private.switchers.draftMessage)
  const [state, setState] = React.useState<SwitcherState>({ status: 'idle' })
  const run = (action: 'contacted' | 'draft', send: () => Promise<unknown>, message: string, leaves: boolean) => {
    if (state.status === 'saving') return
    setState({ status: 'saving', action })
    send().then(
      () => {
        setState({ status: 'idle' })
        props.actions.done(message, leaves)
      },
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  const busy = (action: 'contacted' | 'draft') => state.status === 'saving' && state.action === action
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <MetaLine
          parts={[placeOfItem({ account, community: switcher.community }), relativeTime(switcher.postedAt)]}
          href={switcher.url}
          site={placeLabel(account)}
        />
        <OpenTitle id={props.titleId}>
          {switcher.author.name} <span className="font-mono text-[0.8125rem] font-normal text-ash">{who}</span> is stuck with{' '}
          {switcher.stuckWith.competitor}
        </OpenTitle>
        <Said who="Stuck on:">{switcher.stuckWith.problem}</Said>
      </div>
      <div className="rounded-xl bg-paper-warm px-4 py-3">
        {switcher.title !== null && <h3 className="mb-1 text-sm font-medium">{switcher.title}</h3>}
        <ClampedText text={switcher.text} lines={6} more="Show the whole post" className="text-sm text-graphite" />
      </div>
      {switcher.message !== undefined && (
        // A new draft replaces what the operator typed into the last one.
        <MessageDraft key={switcher.message.draftedAt} text={switcher.message.text} to={who} />
      )}
      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="primary"
          busy={busy('contacted')}
          onClick={() => run('contacted', () => contacted({ switcherId: switcher._id }), `Marked ${who} as contacted.`, true)}
        >
          Contacted
          <span className="sr-only"> {who}</span>
        </Button>
        {profileUrl !== null && (
          <ExternalLinkButton href={profileUrl}>
            Open {who}'s profile
            <ArrowSquareOutIcon aria-hidden size={12} />
          </ExternalLinkButton>
        )}
        <Button
          busy={busy('draft')}
          onClick={() => run('draft', () => draftMessage({ switcherId: switcher._id }), `Drafted a message to ${who}.`, false)}
        >
          {switcher.message === undefined ? 'Draft a message' : 'Draft again'}
        </Button>
        <Button variant="ghost" onClick={() => props.actions.later(`Let ${who} go.`, () => letGo({ switcherId: switcher._id }))}>
          Let go
          <span className="sr-only"> of {who}</span>
        </Button>
      </div>
      {profileUrl === null && <p className="text-xs text-ash">Write to them from their post.</p>}
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </>
  )
}

/** The drafted message, for the operator to change and copy; Stepradar sends nothing. */
function MessageDraft(props: { text: string; to: string }) {
  const [text, setText] = React.useState(props.text)
  const [copied, setCopied] = React.useState(false)
  const id = React.useId()
  return (
    <div className="flex flex-col gap-2">
      <label htmlFor={id} className="text-[13px] font-medium">
        Message to {props.to}, to send yourself
      </label>
      <Textarea
        id={id}
        value={text}
        rows={5}
        maxLength={SWITCHER_MESSAGE_LIMIT * 2}
        className="bg-paper [border-color:var(--color-fog)] focus:[border-color:var(--color-ash)]"
        onChange={(event) => {
          setText(event.target.value)
          setCopied(false)
        }}
      />
      <div className="flex flex-wrap items-center gap-3">
        <Button size="sm" onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true))}>
          {copied ? 'Copied' : 'Copy'}
          <span className="sr-only"> your message to {props.to}</span>
        </Button>
        <p className="text-xs text-ash">Many communities treat an unasked product message as spam: read their rules first.</p>
      </div>
    </div>
  )
}
