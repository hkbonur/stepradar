import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import { communityLabel, placeLabel, placeOf, plural, type Platform } from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useAction, useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { answering } from './reply-actions'
import { Button, Card, ErrorLine, type FormState, SavedNote } from './ui'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'

/**
 * The lists of threads on an account's page (DESIGN.md, Account page), a
 * tab each: what the account posted lately, what the listener read and kept
 * nobody from, and what the writer or the judge passed on.
 */

/** What the account posted lately (private/posted.ts `forAccount`). */
export type Posted = NonNullable<FunctionReturnType<typeof api.private.posted.forAccount>>

/** The threads the listener read this week and did not keep (CONTEXT.md, Dropped thread). */
export type Dropped = NonNullable<FunctionReturnType<typeof api.private.replies.dropped>>

/** The threads the listener kept this week that the writer or the judge passed on. */
export type Passed = NonNullable<FunctionReturnType<typeof api.private.replies.passed>>

/** What the account posted lately, newest first: where, what it answered, a link out, and how many comments came under it. */
export function PostedCard(props: { account: Doc<'accounts'>; posted: Posted }) {
  const { posted } = props
  return (
    <Card title={`Posted, last ${posted.days} days`} count={posted.replies.length}>
      {posted.replies.length === 0 && <p className="text-[13px] text-ash">Nothing went out in the last {posted.days} days.</p>}
      {posted.replies.length > 0 && (
        <ul className="divide-y divide-mist">
          {posted.replies.map((row) => (
            <PostedLine key={row._id} row={row} account={props.account} />
          ))}
        </ul>
      )}
    </Card>
  )
}

function PostedLine(props: { row: Posted['replies'][number]; account: Doc<'accounts'> }) {
  const { row } = props
  const place = row.community === null ? placeLabel(placeOf(props.account)) : communityLabel(props.account.platform, row.community)
  return (
    <li className="flex flex-col gap-0.5 py-3 first:pt-0">
      <p className="text-xs text-ash">
        {place} · posted {relativeTime(row.postedAt)} ·{' '}
        <span className={row.comments > 0 ? 'font-medium text-graphite' : undefined}>
          {row.comments === 0 ? 'no comments' : `${row.comments} ${plural(row.comments, 'comment', 'comments')}`}
        </span>
      </p>
      {row.url === null ? (
        <p className="line-clamp-2 text-sm font-medium">
          {row.answers} <span className="font-normal text-ash">(no link)</span>
        </p>
      ) : (
        <OutLink href={row.url} label={`your reply on ${placeLabel(placeOf(props.account))}`}>
          {row.answers}
        </OutLink>
      )}
    </li>
  )
}

/** A link out to the platform, opening in a new tab: its arrow says it is one, and the underline comes with the pointer. */
function OutLink(props: { href: string; label: string; children: React.ReactNode }) {
  return (
    <a
      href={props.href}
      target="_blank"
      rel="noreferrer"
      className="group line-clamp-2 self-start rounded-sm text-sm font-medium text-ink underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
    >
      {props.children}
      <ArrowSquareOutIcon aria-hidden size={12} className="ml-1 inline align-baseline text-ash group-hover:text-ink" />
      <span className="sr-only">, open {props.label}</span>
    </a>
  )
}

/**
 * What the listener read and did not keep this week: each thread with why,
 * and Draft a reply where the listener got it wrong. A thread leaves the
 * list as the writer starts, so a line above the list says where its draft
 * will wait.
 */
export function DroppedCard(props: { account: Doc<'accounts'>; dropped: Dropped }) {
  const draftDropped = useAction(api.private.replies.draftDropped)
  return (
    <ThreadsCard
      title="Read, nobody found"
      description="The threads the listener read in the last 7 days and kept no reply for, each with why. Draft a reply where it got one wrong."
      empty="Nothing read and passed over in the last 7 days."
      count={props.dropped.length}
    >
      {(onDrafting) =>
        props.dropped.map((row) => (
          <ThreadLine
            key={row._id}
            thread={row.thread}
            platform={props.account.platform}
            when={`dropped ${relativeTime(row.droppedAt)}`}
            reason={row.reason}
            action="Draft a reply"
            onDraft={() => draftDropped({ droppedId: row._id })}
            onDrafting={onDrafting}
          />
        ))
      }
    </ThreadsCard>
  )
}

/** The threads the listener kept this week that the writer or the judge passed on, each with why and Draft anyway. */
export function PassedCard(props: { account: Doc<'accounts'>; passed: Passed }) {
  const draftAnyway = useMutation(api.private.replies.draftAnyway)
  return (
    <ThreadsCard
      title="Passed on by Claude"
      description="The threads the listener kept in the last 7 days that the writer or the judge passed on, each with why. Draft anyway has a reply written all the same."
      empty="Claude passed on nothing in the last 7 days."
      count={props.passed.length}
    >
      {(onDrafting) =>
        props.passed.map((row) => (
          <ThreadLine
            key={row._id}
            thread={row.thread}
            platform={props.account.platform}
            when={`passed ${relativeTime(row.passedAt)}`}
            reason={row.reason}
            action="Draft anyway"
            onDraft={() => draftAnyway({ replyId: row._id })}
            onDrafting={onDrafting}
          />
        ))
      }
    </ThreadsCard>
  )
}

/** One list of the last week's threads with a polite line above it that says where a draft asked for will wait. */
function ThreadsCard(props: {
  title: string
  description: string
  empty: string
  count: number
  children: (onDrafting: (message: string) => void) => React.ReactNode
}) {
  const [said, setSaid] = React.useState<string | null>(null)
  return (
    <Card title={props.title} count={props.count} description={props.description}>
      <div aria-live="polite" className="empty:hidden">
        {said !== null && (
          <p className="pb-2">
            <SavedNote>{said}</SavedNote>
          </p>
        )}
      </div>
      {props.count === 0 && <p className="text-[13px] text-ash">{props.empty}</p>}
      {props.count > 0 && <ul className="divide-y divide-mist">{props.children(setSaid)}</ul>}
    </Card>
  )
}

/** A thread read this week, where it was and when, why nothing waits for it, and the button that asks the writer for a draft. */
function ThreadLine(props: {
  thread: Dropped[number]['thread']
  platform: Platform
  when: string
  reason: string
  action: string
  onDraft: () => Promise<unknown>
  onDrafting: (message: string) => void
}) {
  const [state, setState] = React.useState<FormState>({ status: 'idle' })
  const { thread } = props
  const who = answering(thread, props.platform)
  const send = async () => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      await props.onDraft()
      props.onDrafting(`The writer is drafting a reply to ${who}. It waits in the inbox once written.`)
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <li className="flex flex-col gap-2 py-3 first:pt-1 sm:flex-row sm:items-start sm:gap-4">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <p className="text-xs text-ash">
          {thread.community === null
            ? `${props.when.charAt(0).toUpperCase()}${props.when.slice(1)}`
            : `${communityLabel(props.platform, thread.community)} · ${props.when}`}
        </p>
        <OutLink href={thread.url} label="the thread">
          {thread.title ?? thread.text}
        </OutLink>
        <p className="text-[13px] text-ash">{props.reason}</p>
        {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      </div>
      {/* A list of thirty threads, so the ask is a ghost label on the row's first line that meets the column's right edge, never thirty boxes. */}
      <Button
        size="sm"
        variant="ghost"
        busy={state.status === 'saving'}
        onClick={() => void send()}
        className="-ml-2.5 self-start sm:-mt-1 sm:-mr-2.5 sm:ml-0"
      >
        {props.action}
        <span className="sr-only"> to {who}</span>
      </Button>
    </li>
  )
}
