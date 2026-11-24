import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { communityLabel, handleOf, placeLabel } from '@stepradar/shared'
import { Link } from '@tanstack/react-router'
import { useMutation } from 'convex/react'
import React from 'react'
import { Alert, Button, ErrorLine, LinkButton, Mono } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { formatAge } from '@/lib/format'
import type { Inbox, InboxItem } from '@/lib/use-inbox'

/**
 * The inbox's list pane (DESIGN.md, Inbox): the blockers first, each with
 * what to do, then what waits as compact rows, each a link that opens it
 * beside the list.
 */

/** A draft this close to going stale says so in amber instead of its age. */
const STALE_SOON_MS = 6 * 3_600_000

export const KIND_LABELS: Record<InboxItem['kind'], string> = { reply: 'Reply', comment: 'Comment', switcher: 'Switcher' }

type Blocker = Inbox['blockers'][number]

/** Something only the operator can do, in amber, or in red for a job that failed, with its one action. */
export function BlockerRow(props: { blocker: Blocker }) {
  const { blocker } = props
  return (
    <li>
      {/* The action sits under the words: the list pane is narrow, and a command reads best on its own line. */}
      <Alert tone={blocker.kind === 'job' ? 'danger' : 'warning'} title={blocker.title}>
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
        <LinkButton to="/providers" size="sm">
          Open Settings
        </LinkButton>
      )
    case 'job':
      return <RetryJob jobId={blocker.jobId} />
  }
}

/** The command to run, in mono, with Copy beside it; "Copied" once it is on the clipboard. */
function CopyCommand(props: { command: string }) {
  const [copied, setCopied] = React.useState(false)
  return (
    <span className="flex items-center gap-2">
      <Mono className="rounded-md bg-paper px-1.5 py-0.5">{props.command}</Mono>
      <Button
        size="sm"
        onClick={() => {
          void navigator.clipboard.writeText(props.command).then(() => setCopied(true))
        }}
      >
        {copied ? 'Copied' : 'Copy'}
        <span className="sr-only"> the command</span>
      </Button>
    </span>
  )
}

type RetryState = { status: 'idle' } | { status: 'sending' } | { status: 'queued' } | { status: 'error'; message: string }

/** Retry queues the job again; the blocker closes by itself once it is done. */
function RetryJob(props: { jobId: Id<'jobs'> }) {
  const retry = useMutation(api.private.jobs.retry)
  const [state, setState] = React.useState<RetryState>({ status: 'idle' })
  const send = () => {
    setState({ status: 'sending' })
    retry({ jobId: props.jobId }).then(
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

/** Where an item is: its community as its platform writes it, else its place. */
export function placeOfItem(item: Pick<InboxItem, 'account' | 'community'>): string {
  return item.community === null ? placeLabel(item.account) : communityLabel(item.account.platform, item.community)
}

/** How an item's row ends: its stale time when close, else how long it has waited; what Submit is doing, when it is. */
function RowTime(props: { item: InboxItem; now: number }) {
  const { item } = props
  if (item.kind === 'reply' && item.posting === 'posting') return <span>Posting…</span>
  if (item.kind === 'reply' && item.posting === 'failed') return <span className="font-medium text-signal-red-deep">Post failed</span>
  if (item.staleAt !== null && item.staleAt - props.now <= STALE_SOON_MS) {
    return <span className="font-medium text-alert-amber-deep">stale in {formatAge(item.staleAt - props.now)}</span>
  }
  return <span className="tabular">{formatAge(props.now - item.createdAt)}</span>
}

/** What a row says under its title: the judge's sentence, the quote, or where a comment's answer stands. */
function rowSummary(item: InboxItem): string | null {
  if (item.kind !== 'comment') return item.summary
  if (item.answer === 'draft') return 'Answer drafted'
  if (item.answer === 'drafting') return 'The writer is drafting its answer'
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
            <span className="font-semibold text-graphite">{KIND_LABELS[item.kind]}</span> · {placeOfItem(item)} · {handleOf(item.account)}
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
