import { api } from '@stepradar/convex/_generated/api'
import { askInFlight, briefStale, sameDraft, verdictLabel, type BriefVerdict, type DraftBrief } from '@stepradar/shared'
import { CaretRightIcon, CheckIcon } from '@phosphor-icons/react'
import { useMutation } from 'convex/react'
import React from 'react'
import { SessionAway, type Open, type SessionState } from './open-item-parts'
import { Button, ErrorLine, Spinner } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'
import { useNow } from '@/lib/use-now'

/**
 * Claude's brief on the open reply (DESIGN.md, Inbox; CONTEXT.md, "Brief"):
 * what the post asks, what the comments say, what the rules allow, Claude's
 * call with its why, alternative replies to use in the draft, and what to
 * mind before posting. Open by default once there is one. "Brief me" asks
 * where none was made, "Brief again" on the draft as the editor holds it.
 */

type Reply = Extract<Open, { kind: 'reply' }>['reply']

/** How often the open brief reads its clock: whether an ask still waits is read against it. */
const CLOCK_MS = 30_000

/** A dot beside the call, in the tint of what it asks of the operator. */
const VERDICT_TINT: Record<BriefVerdict, string> = {
  post: 'bg-field-green',
  post_unnamed: 'bg-field-green',
  ask_first: 'bg-note-blue',
  skip: 'bg-alert-amber',
}

export function ReplyBrief(props: {
  reply: Reply
  sponsorName: string
  draft: string
  session: SessionState
  onUse: (text: string, what: string) => void
}) {
  const { reply } = props
  const now = useNow(CLOCK_MS)
  const askBrief = useMutation(api.private.brief.ask)
  const [sent, setSent] = React.useState<{ status: 'idle' } | { status: 'sending' } | { status: 'error'; message: string }>({
    status: 'idle',
  })
  const asking = reply.briefAsk?.kind === 'asking' && askInFlight(reply.briefAsk.at, now)
  const ask = () => {
    setSent({ status: 'sending' })
    askBrief({ replyId: reply._id, draft: props.draft }).then(
      () => setSent({ status: 'idle' }),
      (caught: unknown) => setSent({ status: 'error', message: errorMessage(caught) })
    )
  }
  const brief = reply.brief
  const again = (
    <Button variant={brief === undefined ? 'outline' : 'ghost'} size="sm" busy={sent.status === 'sending'} onClick={ask}>
      {brief === undefined ? 'Brief me' : 'Brief again'}
    </Button>
  )
  return (
    <section aria-labelledby={`${reply._id}-brief`} className="flex flex-col gap-2">
      {brief === undefined ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h3 id={`${reply._id}-brief`} className="text-sm font-medium text-graphite">
            Brief
          </h3>
          {!asking && (
            <>
              <span className="text-xs text-ash">Claude reads the thread, its comments and its rules, and says what it would do.</span>
              {again}
            </>
          )}
        </div>
      ) : (
        <BriefDetails
          brief={brief}
          headingId={`${reply._id}-brief`}
          sponsorName={props.sponsorName}
          draft={props.draft}
          onUse={props.onUse}
          footer={asking ? null : again}
        />
      )}
      <AskState ask={reply.briefAsk} asking={asking} session={props.session} />
      {sent.status === 'error' && <ErrorLine>{sent.message}</ErrorLine>}
    </section>
  )
}

/** Where the next brief stands: Claude at work, an ask that never came back, or why it failed. */
function AskState(props: { ask: Reply['briefAsk']; asking: boolean; session: SessionState }) {
  if (props.ask === undefined) return null
  if (props.asking)
    return (
      <div className="flex flex-col gap-1" role="status">
        <p className="inline-flex items-center gap-2 text-[13px] text-graphite">
          <Spinner /> Claude is reading the thread for a brief…
        </p>
        <SessionAway session={props.session} />
      </div>
    )
  if (props.ask.kind === 'asking') return <p className="text-xs text-ash">The last brief never came back. Ask again.</p>
  return <ErrorLine>The brief failed: {props.ask.error}</ErrorLine>
}

/** The brief itself, in a `details` open by default between mist rules, never a card around the variants' boxes; a reader who knows the thread folds it away. */
function BriefDetails(props: {
  brief: DraftBrief
  headingId: string
  sponsorName: string
  draft: string
  onUse: (text: string, what: string) => void
  footer: React.ReactNode
}) {
  const { brief } = props
  const stale = briefStale(brief, props.draft)
  return (
    <details open className="group border-y border-mist py-2">
      <summary className="flex cursor-pointer list-none flex-wrap items-baseline gap-x-2 rounded-md py-1 outline-none select-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ash [&::-webkit-details-marker]:hidden">
        <CaretRightIcon
          aria-hidden
          size={12}
          weight="bold"
          className="shrink-0 self-center text-ash transition-transform duration-150 ease-out-quint group-open:rotate-90"
        />
        <h3 id={props.headingId} className="text-sm font-medium">
          Brief
        </h3>
        <span className="text-xs text-ash">
          · {verdictLabel(brief.verdict, props.sponsorName)} · {relativeTime(brief.at)}
        </span>
      </summary>
      <div className="flex flex-col gap-4 pt-3 pb-2">
        <div className="flex flex-col gap-1">
          <p className="flex items-center gap-2 text-[0.9375rem] font-semibold">
            <span aria-hidden className={cn('size-2 shrink-0 rounded-full', VERDICT_TINT[brief.verdict])} />
            {verdictLabel(brief.verdict, props.sponsorName)}
          </p>
          <p className="text-[13px] leading-relaxed text-graphite">{brief.why}</p>
        </div>
        <dl className="grid gap-x-4 gap-y-2 text-[13px] leading-relaxed sm:grid-cols-[7.5rem_1fr]">
          <BriefLine term="The post">{brief.summary}</BriefLine>
          <BriefLine term="The comments">{brief.discussion}</BriefLine>
          <BriefLine term="The rules">{brief.rules}</BriefLine>
        </dl>
        <Variants brief={brief} draft={props.draft} onUse={props.onUse} />
        <div className="flex flex-col gap-1">
          <h4 className="text-xs font-semibold text-graphite">Before you post</h4>
          <ul className="list-disc space-y-0.5 pl-5 text-[13px] text-graphite marker:text-smoke">
            {brief.guidance.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </div>
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-mist pt-3">
          <span className="text-xs text-ash">
            {stale ? 'This brief read an earlier draft than the one below.' : 'Claude wrote this from the thread as it was read.'}
          </span>
          {props.footer}
        </div>
      </div>
    </details>
  )
}

function BriefLine(props: { term: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-xs font-semibold text-ash sm:pt-px">{props.term}</dt>
      <dd className="text-graphite">{props.children}</dd>
    </>
  )
}

/**
 * The alternatives, each with Use this, which puts it into the draft; the
 * recommended one is marked, or a line says Claude keeps the draft as it is.
 * One that breaks a rule shows why in place of Use this.
 */
function Variants(props: { brief: DraftBrief; draft: string; onUse: (text: string, what: string) => void }) {
  const { brief } = props
  const recommended = brief.recommended
  return (
    <div className="flex flex-col gap-2">
      <h4 className="text-xs font-semibold text-graphite">Alternatives</h4>
      {recommended.kind === 'draft' && (
        <p className="text-[13px] text-graphite">
          <span className="font-medium text-ink">Claude recommends your draft.</span> {brief.recommendedWhy}
        </p>
      )}
      <ul className="grid gap-2 md:grid-cols-2">
        {brief.variants.map((variant, index) => {
          const picked = recommended.kind === 'variant' && recommended.index === index
          const inDraft = sameDraft(variant.text, props.draft)
          return (
            <li
              key={variant.label}
              className={cn('flex flex-col gap-2 rounded-lg border bg-paper-tint px-3 py-2.5', picked ? 'border-ash' : 'border-mist')}
            >
              <p className="flex flex-wrap items-baseline gap-x-2 text-xs font-semibold text-graphite">
                {variant.label}
                {picked && <span className="font-medium text-field-green-deep">Recommended</span>}
              </p>
              {picked && <p className="text-xs text-ash">{brief.recommendedWhy}</p>}
              <p className="flex-1 text-[13px] leading-relaxed whitespace-pre-line text-ink">{variant.text}</p>
              {variant.problems.length > 0 ? (
                <ul className="space-y-0.5 text-xs text-signal-red-deep">
                  {variant.problems.map((problem) => (
                    <li key={problem}>{problem}</li>
                  ))}
                </ul>
              ) : inDraft ? (
                <span className="inline-flex items-center gap-1 self-start text-xs font-medium text-field-green-deep">
                  <CheckIcon aria-hidden size={12} weight="bold" /> In your draft
                </span>
              ) : (
                <Button size="sm" className="self-start" onClick={() => props.onUse(variant.text, `“${variant.label}”`)}>
                  Use this<span className="sr-only">: {variant.label}</span>
                </Button>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}
