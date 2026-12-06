import { api } from '@stepradar/convex/_generated/api'
import {
  REACH_LABELS,
  REPLY_LIMITS,
  googlePlaceWords,
  handleOf,
  parsePostedLink,
  placeLabel,
  replyLength,
  replyProblems,
  type SkipWhy,
} from '@stepradar/shared'
import { useMutation } from 'convex/react'
import React from 'react'
import { CharacterCounter } from './character-counter'
import { CopyButton } from './copy-button'
import { placeOfItem } from './inbox-list'
import { MetaLine, OpenTitle, Said, type ItemActions, type Open } from './open-item-parts'
import { PostedLinkField } from './posted-link-field'
import { PostToReddit, SkipWhyPicker, answering } from './reply-actions'
import { DraftChat } from './draft-chat'
import { FirstDraftGuide } from './draft-guide'
import type { SessionState } from './open-item-parts'
import { BriefCall, BriefFolds } from './reply-brief'
import { Button, ClampedText, Collapsible, ErrorLine, SavedNote, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'
import { formatCount, relativeTime } from '@/lib/format'
import { useKeptText } from '@/lib/use-kept-text'

/** The open item's reply draft (components/open-item.tsx), and the draft editor a comment's answer shares. */

type OpenDraft = Extract<Open, { kind: 'reply' }>

/**
 * A reply draft to a found thread, in the order the operator decides: the
 * thread's line, title and first lines, Claude's call in one line, the draft
 * box with its actions, then folded why this draft, what backs the call and
 * the draft chat (DESIGN.md, The open reply). The brief's variants and the
 * chat's drafts go into the same editor the operator types in.
 */
export function OpenReply(props: { open: OpenDraft; titleId: string; actions: ItemActions; session: SessionState }) {
  const { reply, account } = props.open
  const thread = reply.thread
  const opened = useMutation(api.private.replies.opened)
  const author = answering(thread, account.platform)
  const draft = useDraftText(reply)
  const [used, setUsed] = React.useState<string | null>(null)
  const use = (text: string, what: string) => {
    draft.setText(text)
    setUsed(what)
    document.getElementById(draftFieldId(reply._id))?.focus()
  }
  return (
    <>
      <FirstDraftGuide sponsor={props.open.sponsorName} />
      <div className="flex flex-col gap-2">
        <MetaLine
          parts={[
            placeOfItem({ account, community: thread.community }),
            thread.author === null ? null : author,
            thread.postedAt === null ? null : relativeTime(thread.postedAt),
            thread.reach === null || thread.reach === 0 ? null : `${formatCount(thread.reach)} ${REACH_LABELS[account.platform]}`,
            // A ranked thread is answered for those who find it on Google (ADR 0018).
            reply.google === undefined ? null : googlePlaceWords(reply.google),
          ]}
          href={thread.url}
          site={placeLabel(account)}
          onOpen={() => void opened({ replyId: reply._id })}
        />
        <OpenTitle id={props.titleId}>{thread.title ?? firstWords(thread.text)}</OpenTitle>
        <ClampedText text={thread.text} more="Show the whole post" lines={3} className="text-sm leading-relaxed text-graphite" />
      </div>
      <BriefCall reply={reply} sponsorName={props.open.sponsorName} draft={draft.text} session={props.session} />
      <DraftEditor
        draft={props.open}
        text={draft}
        used={used === null ? null : { what: used, clear: () => setUsed(null) }}
        account={account}
        author={author}
        answersComment={false}
        actions={props.actions}
      />
      <div className="flex flex-col gap-1">
        {(reply.judgeNote !== undefined || reply.brief !== undefined) && (
          <Collapsible summary="Why this draft">
            <div className="flex max-w-[65ch] flex-col gap-2 pb-2 pl-5 text-[13px] leading-relaxed text-graphite">
              {reply.brief !== undefined && <p>{reply.brief.why}</p>}
              {reply.judgeNote !== undefined && <Said who="The judge:">{reply.judgeNote}</Said>}
            </div>
          </Collapsible>
        )}
        {reply.brief !== undefined && <BriefFolds brief={reply.brief} draft={draft.text} onUse={use} />}
        <DraftChat replyId={reply._id} draft={draft.text} session={props.session} onUse={use} />
      </div>
    </>
  )
}

/** A thread's first words, as a title where it has none. */
function firstWords(text: string): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > 90 ? `${flat.slice(0, 89)}…` : flat
}

/** How near its platform's long limit a draft must come before its counter shows. */
const COUNTER_NEAR = 0.8

type DraftState = { status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }

/** The draft as the operator edits it, kept in this browser until it goes out or is passed on (`useKeptText`). */
export interface DraftText {
  text: string
  setText: (text: string) => void
  forget: () => void
}

export function useDraftText(reply: { _id: string; text: string }): DraftText {
  const [text, setText, forget] = useKeptText(`reply-text:${reply._id}`, reply.text)
  return { text, setText, forget }
}

/** The draft's field, by its reply: a variant or a chat's draft put into it hands it focus. */
function draftFieldId(replyId: string): string {
  return `draft-${replyId}`
}

/**
 * The draft, to edit and send: on Reddit, Post to Reddit posts it as edited
 * (ADR 0009); elsewhere the operator posts it and says so, with its link if
 * they have it. Copy puts it on the clipboard; Skip asks why on a found
 * thread, and on a comment's answer lets the comment go with it. The edits
 * are kept in this browser until it goes out or is passed on.
 */
export function DraftEditor(props: {
  draft: Pick<OpenDraft, 'reply' | 'post'>
  text: DraftText
  /** What was last put into the draft from the brief or the chat, said above it until the operator types. */
  used?: { what: string; clear: () => void } | null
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
  const { text, setText, forget: forgetText } = props.text
  const [url, setUrl, forgetUrl] = useKeptText(`reply-link:${reply._id}`, '')
  const [askingWhy, setAskingWhy] = React.useState(false)
  const [state, setState] = React.useState<DraftState>({ status: 'idle' })
  const id = draftFieldId(reply._id)
  const problems = replyProblems(text, platform)
  const length = replyLength(text, platform)
  const limit = REPLY_LIMITS[platform]
  const counted = length >= limit * COUNTER_NEAR
  const linkInvalid = parsePostedLink(props.account, url).kind === 'invalid'
  const forget = () => {
    forgetText()
    forgetUrl()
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
  const yours = props.answersComment ? 'Your answer' : 'Your reply'
  return (
    <div className="flex flex-col gap-2">
      {props.used && (
        <p role="status" className="text-xs text-graphite">
          <SavedNote>Put {props.used.what} into your draft.</SavedNote> Edit it as you like before you post.
        </p>
      )}
      <section
        aria-label={yours}
        className="surface flex flex-col has-[textarea:focus]:border-accent has-[textarea:focus]:ring-2 has-[textarea:focus]:ring-accent/20"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 px-4 pt-3 text-[13px]">
          <label htmlFor={id} className="text-ash">
            {yours} as {handleOf(props.account)}
            {reply.operatorAsked && ' · you asked for this one'}
          </label>
          {counted ? (
            <CharacterCounter id={`${id}-counter`} length={length} limit={limit} />
          ) : (
            <span id={`${id}-hint`} className="sr-only">
              Rewrite it in your words if you like
            </span>
          )}
        </div>
        <Textarea
          id={id}
          value={text}
          rows={4}
          aria-describedby={`${counted ? `${id}-counter` : `${id}-hint`} ${id}-problems`}
          aria-invalid={problems.length > 0}
          className="min-h-24 rounded-none border-0 bg-transparent px-4 pt-2 pb-3 text-[15px] leading-[1.6] focus:ring-0 aria-invalid:border-0"
          onChange={(event) => {
            setText(event.target.value)
            props.used?.clear()
            if (state.status === 'error') setState({ status: 'idle' })
          }}
        />
        <ul id={`${id}-problems`} aria-live="polite" className="space-y-0.5 px-4 pb-2 text-xs text-signal-red-deep empty:hidden">
          {problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
        {post.kind === 'by_hand' && (
          <div className="flex flex-col gap-1 border-t border-paper-warm px-4 py-2.5">
            {reply.asksForLink && (
              <p className="text-xs text-ash">Posted it already? Paste its link and say so, so the comments under it come back.</p>
            )}
            <PostedLinkField
              place={props.account}
              label={`Link to your reply to ${props.author}`}
              value={url}
              onChange={setUrl}
              placeholder="Link to your reply, once posted (optional)"
              className="max-w-md"
            />
          </div>
        )}
        <div className="flex flex-wrap items-center gap-2 border-t border-paper-warm px-3 py-2.5">
          <Button
            aria-expanded={props.answersComment ? undefined : askingWhy}
            onClick={() => (props.answersComment ? skipFor(undefined) : setAskingWhy((asking) => !asking))}
          >
            {props.answersComment ? 'Let it go' : 'Skip…'}
            <span className="sr-only">
              {' '}
              {props.author}'s {props.answersComment ? 'comment' : 'post'}
            </span>
          </Button>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <CopyButton text={text} what={`your reply to ${props.author}`} size="md" onCopied={() => void opened({ replyId: reply._id })} />
            {post.kind === 'submit' ? (
              <PostToReddit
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
          </div>
        </div>
      </section>
      <p className="text-xs text-ash">
        {post.kind === 'submit'
          ? `Post to Reddit posts exactly this text from ${handleOf(props.account)}.`
          : `Post it yourself on ${placeLabel(props.account)}, then say so here.`}
      </p>
      {askingWhy && <SkipWhyPicker question={`Why skip ${props.author}'s post?`} onPick={skipFor} onCancel={() => setAskingWhy(false)} />}
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}
