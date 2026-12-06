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
import { Button, Card, Collapsible, Empty, ErrorLine, type FormState, PageBody, Pill, SavedNote, Skeleton } from '@/components/ui'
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
  if (data === undefined) return <Skeleton className="m-6 h-96 max-w-[46rem] rounded-[10px]" />
  if (data === null) {
    return (
      <PageBody>
        <Empty
          action={
            <Link to="/" className="text-[13px] font-medium text-accent hover:underline">
              Back to the inbox
            </Link>
          }
        >
          This account does not exist, or it was deleted.
        </Empty>
      </PageBody>
    )
  }
  return (
    <>
      <AccountHeader account={data.account} working={data.working} />
      <PageBody>
        <WhereItListens account={data.account} communities={data.communities} asked={data.asked} offered={data.offered} />
        <PostedCard account={data.account} />
        {/* What is opened only now and then, as one list of folds under a hairline each, never three sections of one line. */}
        <div className="divide-y divide-mist border-y border-mist *:py-1">
          <Collapsible summary="How it writes" meta="Who it talks to, tone, rules and facts">
            <div className="space-y-8 pt-2 pb-5">
              <ProfileCard account={data.account} />
              <MemoryCard accountId={data.account._id} />
            </div>
          </Collapsible>
          <ReadNotKept account={data.account} />
        </div>
      </PageBody>
    </>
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
      <header className="relative flex min-h-11 flex-wrap items-center gap-x-3 gap-y-2 border-b border-mist px-4 py-1.5 sm:px-5">
        <AccountMark platform={account.platform} size={16} bare state={accountState({ working: props.working, paused: account.paused })} />
        <h1 className="min-w-0 truncate text-metric">{handleOf(account)}</h1>
        <span className="text-[13px] text-ash">on {placeLabel(placeOf(account))}</span>
        {account.paused && <Pill>Paused</Pill>}
        <WaitingLink account={account} />
        <div className="ml-auto flex items-center gap-2">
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
      <QueuedLine state={state} className="px-4 sm:px-10 [&>p]:pt-2" />
    </>
  )
}

/**
 * What waits in the inbox for the account, its blockers too (lib/use-inbox.ts `waitingFor`), a link to the inbox
 * filtered to it. Nothing while nothing waits: the bar says only what asks for the operator.
 */
function WaitingLink(props: { account: Doc<'accounts'> }) {
  const inbox = useInbox()
  if (inbox === undefined) return null
  const count = waitingFor(inbox, props.account._id)
  if (count === 0) return null
  return (
    <Link
      to="/"
      search={{ account: props.account._id }}
      className="rounded-sm text-[13px] font-medium text-alert-amber-deep outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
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
          className="absolute top-full right-0 z-10 mt-2 w-full max-w-96 rounded-lg border border-mist bg-paper p-3 shadow-lg"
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

function PostedLine(props: { row: PostedRow; account: Doc<'accounts'> }) {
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
    <Collapsible summary={props.summary} count={props.count} meta="Last 7 days">
      <div className="pb-2 pl-5">
        <div aria-live="polite" className="empty:hidden">
          {said !== null && (
            <p className="pb-2">
              <SavedNote>{said}</SavedNote>
            </p>
          )}
        </div>
        {props.count === 0 && <p className="text-[13px] text-ash">{props.empty}</p>}
        {props.count > 0 && <ul className="divide-y divide-mist">{props.children(setSaid)}</ul>}
      </div>
    </Collapsible>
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
