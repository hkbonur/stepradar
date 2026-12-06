import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { communityLabel, handleOf, placeLabel, type CompetitorSite, type PlatformPlace } from '@stepradar/shared'
import { Link } from '@tanstack/react-router'
import { useMutation } from 'convex/react'
import React from 'react'
import { CopyCommand } from './copy-button'
import { listRowProps, type OpenRow } from './list-detail'
import { Button, ErrorLine, LinkButton } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { formatAge } from '@/lib/format'
import { SETTINGS_SECTIONS } from '@/lib/settings-sections'
import type { Inbox, InboxItem } from '@/lib/use-inbox'

/**
 * The inbox's parts (DESIGN.md, Inbox): each blocker as a strip with what
 * to do, and what waits as two-line rows, each a link that opens it beside
 * the list.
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

/** Each kind's name over its group in the list. */
export const KIND_GROUPS: Record<InboxItem['kind'], string> = {
  reply: 'Replies',
  comment: 'Comments',
  switcher: 'Switchers',
  backlink: 'Backlinks',
  prospect: 'Prospects',
}

type Blocker = Inbox['blockers'][number]

/** The blockers that say something failed, in red: the rest wait on a step only the operator takes. */
const FAILURES: ReadonlySet<Blocker['kind']> = new Set(['job', 'community', 'backlinks', 'prospects', 'ai_answers'])

/**
 * Something only the operator can do, as a strip under the inbox's bar: a dot,
 * its title and what to do in one line, its one action at the right. Amber
 * waits on the operator; red is a job, a competitor community's read, a
 * backlink, prospect or AI answer pass that failed.
 */
export function BlockerRow(props: { blocker: Blocker }) {
  const { blocker } = props
  const failed = FAILURES.has(blocker.kind)
  return (
    <li
      className={cn('flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b px-4 py-2 text-[13px] sm:px-5', {
        'border-alert-amber-line bg-alert-amber-soft text-alert-amber-deep': !failed,
        'border-signal-red-line bg-signal-red-soft text-signal-red-deep': failed,
      })}
    >
      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', failed ? 'bg-signal-red' : 'bg-alert-amber')} />
      <p className="min-w-0 flex-1 basis-64">
        <span className="font-medium">{blocker.title}</span> · {blocker.text}
      </p>
      <BlockerAction blocker={blocker} />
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
        <LinkButton to="/settings" search={{ id: SETTINGS_SECTIONS.extension }} size="sm">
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
    <span className="flex flex-col items-end gap-1" aria-live="polite">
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

/**
 * One thing that waits, as two lines: its title, then where it is, whose and
 * how long it has waited. Its kind is the group it sits under.
 */
export function ItemRow(props: { item: InboxItem; open: OpenRow; now: number }) {
  const { item } = props
  return (
    <li>
      <Link to="/" search={(prev) => ({ ...prev, item: item.id })} {...listRowProps(item.id, props.open)}>
        <span className="truncate text-sm font-medium text-ink">{item.kind === 'comment' ? `“${item.title.trim()}”` : item.title}</span>
        <span className="flex min-w-0 gap-1 text-[13px] text-ash">
          <span className="min-w-0 truncate">
            <span className="sr-only">{KIND_LABELS[item.kind]}, </span>
            {item.place}
            {item.account !== null && ` · ${handleOf(item.account)}`}
          </span>
          {item.kind === 'comment' && item.answer !== 'draft' && (
            <span className="shrink-0">· {item.answer === 'drafting' ? 'Claude is drafting' : 'Answer it yourself'}</span>
          )}
          <span className="shrink-0">
            · <RowTime item={item} now={props.now} />
          </span>
        </span>
      </Link>
    </li>
  )
}
