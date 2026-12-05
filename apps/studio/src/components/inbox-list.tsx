import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { communityLabel, handleOf, placeLabel, type CompetitorSite, type PlatformPlace } from '@stepradar/shared'
import { Link } from '@tanstack/react-router'
import { useMutation } from 'convex/react'
import React from 'react'
import { CopyCommand } from './copy-button'
import { Alert, Button, ErrorLine, LinkButton } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { formatAge } from '@/lib/format'
import { SETTINGS_ANCHORS } from '@/lib/settings-anchors'
import type { Inbox, InboxItem } from '@/lib/use-inbox'

/**
 * The inbox's list pane (DESIGN.md, Inbox): the blockers first, each with
 * what to do, then what waits as compact rows, each a link that opens it
 * beside the list.
 */

/** A draft this close to going stale says so in amber instead of its age. */
const STALE_SOON_MS = 6 * 3_600_000

export const KIND_LABELS: Record<InboxItem['kind'], string> = {
  reply: 'Reply',
  comment: 'Comment',
  switcher: 'Switcher',
  backlink: 'Backlink',
  prospect: 'Prospect',
}

type Blocker = Inbox['blockers'][number]

/** The blockers that say something failed, in red: the rest wait on a step only the operator takes. */
const FAILURES: ReadonlySet<Blocker['kind']> = new Set(['job', 'community', 'backlinks', 'prospects', 'ai_answers'])

/** Something only the operator can do, in amber, or in red for a job, a competitor community's read, a backlink pass or an AI answer pass that failed, with its one action. */
export function BlockerRow(props: { blocker: Blocker }) {
  const { blocker } = props
  return (
    <li>
      {/* The action sits under the words: the list pane is narrow, and a command reads best on its own line. */}
      <Alert tone={FAILURES.has(blocker.kind) ? 'danger' : 'warning'} title={blocker.title}>
        <p>{blocker.text}</p>
        <div className="mt-2">
          <BlockerAction blocker={blocker} />
        </div>
      </Alert>
    </li>
  )
}

function BlockerAction(props: { blocker: Blocker }) {
  const { blocker } = props
  switch (blocker.kind) {
    case 'session':
      return <CopyCommand command={blocker.command} />
    case 'extension':
      return (
        <LinkButton to="/settings" hash={SETTINGS_ANCHORS.extension} size="sm">
          Open Settings
        </LinkButton>
      )
    case 'subreddits':
    case 'unreadable':
      return (
        <LinkButton to="/accounts/$accountId" params={{ accountId: blocker.accountId }} size="sm">
          Open its page
        </LinkButton>
      )
    case 'job':
      return <RetryJob jobId={blocker.jobId} />
    case 'community':
      return <ReadAgain site={blocker.site} />
    case 'backlinks':
      return <FindAgain />
    case 'prospects':
      return <FindProspectsAgain segmentId={blocker.segmentId} />
    case 'ai_answers':
      return <AskAgain />
  }
}

type RetryState = { status: 'idle' } | { status: 'sending' } | { status: 'queued' } | { status: 'error'; message: string }

/** Retry queues the job again; the blocker closes by itself once it is done. */
function RetryJob(props: { jobId: Id<'jobs'> }) {
  const retry = useMutation(api.private.jobs.retry)
  return <RetryButton send={() => retry({ jobId: props.jobId })} />
}

/** Retry reads a competitor community again; the blocker closes once a pass reads it. */
function ReadAgain(props: { site: CompetitorSite }) {
  const readNow = useMutation(api.private.competitors.readNow)
  return <RetryButton send={() => readNow({ site: props.site })} />
}

/** Retry runs a backlink pass now; the blocker closes once a pass reads. */
function FindAgain() {
  const find = useMutation(api.private.backlinks.find)
  return <RetryButton send={() => find({})} />
}

/** Retry runs the segment's prospect pass now; the blocker closes once a pass reads. */
function FindProspectsAgain(props: { segmentId: Id<'segments'> }) {
  const find = useMutation(api.private.prospects.find)
  return <RetryButton send={() => find({ segmentId: props.segmentId })} />
}

/** Retry runs an AI answer pass now; the blocker closes once a pass reads. */
function AskAgain() {
  const ask = useMutation(api.private.aiAnswers.ask)
  return <RetryButton send={() => ask({})} />
}

function RetryButton(props: { send: () => Promise<unknown> }) {
  const [state, setState] = React.useState<RetryState>({ status: 'idle' })
  const send = () => {
    setState({ status: 'sending' })
    props.send().then(
      () => setState({ status: 'queued' }),
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  return (
    <span className="flex flex-col items-start gap-1" aria-live="polite">
      <Button size="sm" busy={state.status === 'sending'} onClick={send}>
        {state.status === 'queued' ? 'Queued again' : 'Retry'}
      </Button>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </span>
  )
}

/** Where an open item of an account is: its community as its platform writes it, else the account's place. */
export function placeOfItem(item: { account: PlatformPlace; community: string | null }): string {
  return item.community === null ? placeLabel(item.account) : communityLabel(item.account.platform, item.community)
}

/** How an item's row ends: its stale time when close, else how long it has waited; what Submit is doing, when it is. */
function RowTime(props: { item: InboxItem; now: number }) {
  const { item } = props
  if (item.kind === 'reply' && item.posting === 'posting') return <span>Posting…</span>
  if (item.kind === 'reply' && item.posting === 'failed') return <span className="font-medium text-signal-red-deep">Post failed</span>
  // Past its time, a draft is passed on by its account's next sweep, which a paused account does not run.
  if (item.staleAt !== null && item.staleAt <= props.now) return <span className="font-medium text-alert-amber-deep">stale</span>
  if (item.staleAt !== null && item.staleAt - props.now <= STALE_SOON_MS) {
    return <span className="font-medium text-alert-amber-deep">stale in {formatAge(item.staleAt - props.now)}</span>
  }
  return <span className="tabular">{formatAge(props.now - item.createdAt)}</span>
}

/** What a row says under its title: the judge's sentence, the quote, or where a comment's answer stands. */
function rowSummary(item: InboxItem): string | null {
  if (item.kind !== 'comment') return item.summary
  if (item.answer === 'draft') return 'Answer drafted'
  if (item.answer === 'drafting') return 'Claude is drafting an answer'
  return 'No answer coming: answer it yourself, or let it go'
}

/**
 * One thing that waits, as a row: its kind, place and account, its age, its
 * title and one line; current while it is open. The item that opens by
 * default shows open only beside the list, on a wide screen: on a narrow one
 * nothing is open until the operator opens it.
 */
export function ItemRow(props: { item: InboxItem; open: 'chosen' | 'default' | null; now: number }) {
  const { item } = props
  const summary = rowSummary(item)
  return (
    <li>
      <Link
        to="/"
        search={(prev) => ({ ...prev, item: item.id })}
        aria-current={props.open === null ? undefined : 'true'}
        className={cn(
          'flex flex-col gap-0.5 px-4 py-3 outline-none hover:bg-paper-tint focus-visible:ring-2 focus-visible:ring-ash focus-visible:ring-inset',
          {
            'bg-paper-warm hover:bg-paper-warm': props.open === 'chosen',
            'lg:bg-paper-warm lg:hover:bg-paper-warm': props.open === 'default',
          }
        )}
      >
        <span className="flex items-baseline justify-between gap-3 text-xs text-ash">
          <span className="min-w-0 truncate">
            <span className="font-semibold text-graphite">{KIND_LABELS[item.kind]}</span> · {item.place}
            {item.account !== null && ` · ${handleOf(item.account)}`}
          </span>
          <span className="shrink-0">
            <RowTime item={item} now={props.now} />
          </span>
        </span>
        <span className="line-clamp-2 font-medium text-ink">{item.kind === 'comment' ? `“${item.title.trim()}”` : item.title}</span>
        {summary !== null && <span className="truncate text-[13px] text-ash">{summary}</span>}
      </Link>
    </li>
  )
}
