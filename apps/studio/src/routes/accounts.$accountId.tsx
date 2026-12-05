import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import { accountInWords, communityLabel, handleOf, placeLabel, placeOf, plural, type Platform } from '@stepradar/shared'
import { ArrowSquareOutIcon, DotsThreeIcon } from '@phosphor-icons/react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useAction, useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { AccountMark, accountState } from '@/components/account-mark'
import { ProfileCard } from '@/components/account-profile'
import { DeleteAccount } from '@/components/delete-account'
import { MemoryCard } from '@/components/memory-card'
import { QueuedLine, useQueuedAction } from '@/components/queued-action'
import { answering } from '@/components/reply-actions'
import { Button, Card, Collapsible, Empty, ErrorLine, type FormState, Pill, SavedNote, Skeleton } from '@/components/ui'
import { WhereItListens } from '@/components/where-it-listens'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'
import { useInbox, waitingFor } from '@/lib/use-inbox'
import { usePageTitle } from '@/lib/use-page-title'

export const Route = createFileRoute('/accounts/$accountId')({ component: AccountPage })

/**
 * One account's page (DESIGN.md, Account page), top to bottom: who it is with
 * what waits in the inbox for it, Pause and the menu that deletes it; then
 * what is working, where it listens with what each place found and what it
 * posted; then, folded, how it writes (its profile, rules and facts) and the
 * threads it read and did not keep.
 */
function AccountPage() {
  const params = Route.useParams()
  const data = useQuery(api.private.accounts.get, { accountId: params.accountId })
  usePageTitle(data ? handleOf(data.account) : null)
  if (data === undefined) return <Skeleton className="h-96 max-w-[52rem] rounded-xl" />
  if (data === null) {
    return (
      <Empty
        action={
          <Link to="/" className="text-sm font-medium text-graphite underline decoration-fog underline-offset-2 hover:text-ink">
            Back to the inbox
          </Link>
        }
      >
        This account does not exist, or it was deleted.
      </Empty>
    )
  }
  return (
    <div className="max-w-[52rem]">
      <AccountHeader account={data.account} working={data.working} />
      <div className="space-y-6">
        <WhereItListens account={data.account} communities={data.communities} asked={data.asked} offered={data.offered} />
        <PostedCard account={data.account} />
        <Collapsible summary="How it writes" meta="Who it talks to, tone, rules and facts">
          <div className="space-y-6 pt-3">
            <ProfileCard account={data.account} />
            <MemoryCard accountId={data.account._id} />
          </div>
        </Collapsible>
        <ReadNotKept account={data.account} />
      </div>
    </div>
  )
}

/**
 * The account's mark and handle, where it is, what waits in the inbox for it
 * (a link to the inbox filtered to it), Pause or Resume, and the menu that
 * deletes it. Pause says what it did in a polite line under it.
 */
function AccountHeader(props: { account: Doc<'accounts'>; working: boolean }) {
  const { account } = props
  const setPaused = useMutation(api.private.accounts.setPaused)
  const { state, run, busy } = useQueuedAction<'pause'>()
  return (
    <>
      <header className="relative mb-1 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
        <div className="flex min-w-0 items-center gap-3.5">
          <AccountMark platform={account.platform} size={40} state={accountState({ working: props.working, paused: account.paused })} />
          <div className="min-w-0">
            <h1 className="truncate font-mono text-metric">{handleOf(account)}</h1>
            <p className="mt-1 flex flex-col items-start gap-x-2 gap-y-1 text-sm text-ash sm:flex-row sm:flex-wrap sm:items-center">
              <span className="flex items-center gap-2">
                on {placeLabel(placeOf(account))}
                {account.paused && <Pill>Paused</Pill>}
              </span>
              {/* A phone stacks the two, so the dot never dangles at the end of a line. */}
              <span aria-hidden className="hidden sm:inline">
                ·
              </span>
              <WaitingLink account={account} />
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <Button
            size="sm"
            variant={account.paused ? 'primary' : 'outline'}
            busy={busy('pause')}
            onClick={() =>
              void run(
                'pause',
                () => setPaused({ accountId: account._id, paused: !account.paused }),
                account.paused
                  ? `${accountInWords(account)} is working again.`
                  : `${accountInWords(account)} is paused: nothing listens or drafts for it until you resume.`
              )
            }
          >
            {account.paused ? 'Resume' : 'Pause'}
          </Button>
          <AccountMenu account={account} />
        </div>
      </header>
      <QueuedLine state={state} className="mb-4 min-h-4" />
    </>
  )
}

/** What waits in the inbox for the account, its blockers too (lib/use-inbox.ts `waitingFor`), a link to the inbox filtered to it. */
function WaitingLink(props: { account: Doc<'accounts'> }) {
  const inbox = useInbox()
  if (inbox === undefined) return <Skeleton className="h-3 w-28" />
  const count = waitingFor(inbox, props.account._id)
  if (count === 0) return <span>Nothing waits in the inbox</span>
  return (
    <Link
      to="/"
      search={{ account: props.account._id }}
      className="font-medium text-alert-amber-deep underline decoration-alert-amber/40 underline-offset-2 hover:decoration-alert-amber-deep"
    >
      <span className="tabular">{count}</span> {plural(count, 'waits', 'wait')} in the inbox
    </Link>
  )
}

/**
 * The account's menu: a button that opens a small panel over the page with
 * Delete account and its inline confirm. Escape or a press outside closes it,
 * and Escape hands focus back to the button.
 */
function AccountMenu(props: { account: Doc<'accounts'> }) {
  const [open, setOpen] = React.useState(false)
  const wrap = React.useRef<HTMLDivElement>(null)
  const trigger = React.useRef<HTMLButtonElement>(null)
  const panelId = React.useId()
  React.useEffect(() => {
    if (!open) return
    const outside = (event: PointerEvent) => {
      if (event.target instanceof Node && !wrap.current?.contains(event.target)) setOpen(false)
    }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])
  return (
    // The panel hangs from the header's right edge (the header is its positioned parent), so on a phone, where the
    // buttons wrap under the handle, it still stays on the page.
    <div
      ref={wrap}
      onKeyDown={(event) => {
        if (event.key !== 'Escape' || !open) return
        setOpen(false)
        trigger.current?.focus()
      }}
    >
      <Button
        ref={trigger}
        size="sm"
        variant="ghost"
        aria-label={`More for ${accountInWords(props.account)}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => setOpen((current) => !current)}
      >
        <DotsThreeIcon aria-hidden size={16} weight="bold" />
      </Button>
      {open && (
        <div
          id={panelId}
          className="absolute top-full right-0 z-10 mt-2 w-full max-w-96 rounded-xl border border-mist bg-paper p-3 shadow-lg"
        >
          <DeleteAccount accountId={props.account._id} title={accountInWords(props.account)} />
        </div>
      )}
    </div>
  )
}

type PostedRow = NonNullable<FunctionReturnType<typeof api.private.posted.forAccount>>['replies'][number]

/** What the account posted lately, newest first: where, what it answered, a link out, and how many comments came under it. */
function PostedCard(props: { account: Doc<'accounts'> }) {
  const posted = useQuery(api.private.posted.forAccount, { accountId: props.account._id })
  if (posted === undefined) return <Skeleton className="h-32 rounded-xl" />
  if (posted === null) return null
  return (
    <Card title={`Posted, last ${posted.days} days`} count={posted.replies.length} flush>
      {posted.replies.length === 0 && <p className="card-x py-4 text-sm text-ash">Nothing went out in the last {posted.days} days.</p>}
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

function PostedLine(props: { row: PostedRow; account: Doc<'accounts'> }) {
  const { row } = props
  const place = row.community === null ? placeLabel(placeOf(props.account)) : communityLabel(props.account.platform, row.community)
  return (
    <li className="card-x flex flex-col gap-0.5 py-3">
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

/** A link out to the platform, opening in a new tab, with its arrow. */
function OutLink(props: { href: string; label: string; children: React.ReactNode }) {
  return (
    <a
      href={props.href}
      target="_blank"
      rel="noreferrer"
      className="group line-clamp-2 self-start text-sm font-medium text-ink underline decoration-fog underline-offset-2 hover:decoration-ink"
    >
      {props.children}
      <ArrowSquareOutIcon aria-hidden size={12} className="ml-1 inline align-baseline text-ash group-hover:text-ink" />
      <span className="sr-only">, open {props.label}</span>
    </a>
  )
}

type DroppedRow = NonNullable<FunctionReturnType<typeof api.private.replies.dropped>>[number]

/**
 * What the listener read and did not keep this week (CONTEXT.md, Dropped
 * thread), folded: each thread with why, and Draft a reply where the listener
 * got it wrong. Beside it, the threads it kept that the writer or the judge
 * passed on, with Draft anyway. A thread leaves its list as the writer
 * starts, so a line above the list says where its draft will wait.
 */
function ReadNotKept(props: { account: Doc<'accounts'> }) {
  const dropped = useQuery(api.private.replies.dropped, { accountId: props.account._id })
  const passed = useQuery(api.private.replies.passed, { accountId: props.account._id })
  const draftDropped = useAction(api.private.replies.draftDropped)
  const draftAnyway = useMutation(api.private.replies.draftAnyway)
  const { platform } = props.account
  return (
    <>
      {dropped !== undefined && dropped !== null && (
        <ThreadsFold summary="Read, nobody found" empty="Nothing read and passed over in the last 7 days." count={dropped.length}>
          {(onDrafting) =>
            dropped.map((row) => (
              <ThreadLine
                key={row._id}
                thread={row.thread}
                platform={platform}
                when={`dropped ${relativeTime(row.droppedAt)}`}
                reason={row.reason}
                action="Draft a reply"
                onDraft={() => draftDropped({ droppedId: row._id })}
                onDrafting={onDrafting}
              />
            ))
          }
        </ThreadsFold>
      )}
      {passed !== undefined && passed !== null && (
        <ThreadsFold summary="Passed on by Claude" empty="Claude passed on nothing in the last 7 days." count={passed.length}>
          {(onDrafting) =>
            passed.map((row) => (
              <ThreadLine
                key={row._id}
                thread={row.thread}
                platform={platform}
                when={`passed ${relativeTime(row.passedAt)}`}
                reason={row.reason}
                action="Draft anyway"
                onDraft={() => draftAnyway({ replyId: row._id })}
                onDrafting={onDrafting}
              />
            ))
          }
        </ThreadsFold>
      )}
    </>
  )
}

/** One folded list of the last week's threads with a polite line above it that says where a draft asked for will wait. */
function ThreadsFold(props: {
  summary: string
  empty: string
  count: number
  children: (onDrafting: (message: string) => void) => React.ReactNode
}) {
  const [said, setSaid] = React.useState<string | null>(null)
  return (
    <Card flush>
      <Collapsible summary={props.summary} count={props.count} meta="Last 7 days" inset>
        <div aria-live="polite" className="card-x empty:hidden">
          {said !== null && (
            <p className="pt-3">
              <SavedNote>{said}</SavedNote>
            </p>
          )}
        </div>
        {props.count === 0 && <p className="card-x py-4 text-sm text-ash">{props.empty}</p>}
        {props.count > 0 && <ul className="divide-y divide-mist">{props.children(setSaid)}</ul>}
      </Collapsible>
    </Card>
  )
}

/** A thread read this week, where it was and when, why nothing waits for it, and the button that asks the writer for a draft. */
function ThreadLine(props: {
  thread: DroppedRow['thread']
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
    <li className="card-x flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:gap-4">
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
      <Button size="sm" busy={state.status === 'saving'} onClick={() => void send()} className="self-start">
        {props.action}
        <span className="sr-only"> to {who}</span>
      </Button>
    </li>
  )
}
