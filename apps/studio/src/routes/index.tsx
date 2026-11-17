import { api } from '@stepradar/convex/_generated/api'
import { Link, Navigate, createFileRoute, useRouter } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import React from 'react'
import { z } from 'zod'
import { ArrowRightIcon } from '@phosphor-icons/react'
import { AccountLabel } from '@/components/account-mark'
import { CommentRow } from '@/components/comment-row'
import { NotificationList } from '@/components/notification-list'
import { FoundCard } from '@/components/found-card'
import { ReplyEditor } from '@/components/reply-editor'
import { SwitcherCard } from '@/components/switcher-card'
import { Alert, Card, Empty, LinkButton, PageHeader, Skeleton, TabNav } from '@/components/ui'
import { cn } from '@/lib/cn'
import { formatDay, plural, todayKey } from '@/lib/format'
import { useLastVisit } from '@/lib/use-last-visit'
import { listenedLine, waitingLine, type Waiting } from '@/lib/waiting'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'

/** Today's lists, each a tab: the comments waiting, the reply drafts, the threads found on the web to paste, the people stuck with a competitor. */
const TABS = ['comments', 'replies', 'unread', 'switchers'] as const
type TodayTab = (typeof TABS)[number]

const searchSchema = z.object({ tab: z.enum(TABS).optional() })

export const Route = createFileRoute('/')({ component: TodayPage, validateSearch: searchSchema })

/** How often Today reads its clock again, so the day and the drafts' freshness keep up while the page stays open. */
const TODAY_CLOCK_MS = 60_000

/** The step Today's query moves its clock by: an hour keeps the drafts' freshness current, and a new day shows within it. */
const TODAY_STEP_MS = 3_600_000

type TodayView = NonNullable<ReturnType<typeof useStableQuery<typeof api.private.today.view>>>

/** The tab Today opens on without one in the address: the first list with something in it, comments first. */
function firstTab(today: TodayView): TodayTab {
  if (today.comments.total > 0) return 'comments'
  if (today.drafts.total > 0) return 'replies'
  if (today.unread.total > 0) return 'unread'
  if (today.switchers.total > 0) return 'switchers'
  return 'comments'
}

/**
 * Today (docs/plan.md, "Studio screens"): what the operator does next, from
 * the top. The lead says in one sentence what waits; the checklist as an
 * alert; then the next steps, and the comments that wait for an answer, the
 * reply drafts that deserve the next minute most and the people stuck with
 * a competitor, one tab each, every item its own card; beside them, from
 * 1280px, the next steps above what was pushed lately.
 */
function TodayPage() {
  const search = Route.useSearch()
  const accounts = useQuery(api.private.accounts.list, {})
  const now = useNow(TODAY_CLOCK_MS)
  // The last answer stays while the next hour's loads, so nothing the operator is editing unmounts.
  const today = useStableQuery(api.private.today.view, { now: Math.floor(now / TODAY_STEP_MS) * TODAY_STEP_MS })
  const lastVisit = useLastVisit()
  const [status, setStatus] = React.useState<string | null>(null)
  const statusRef = React.useRef<HTMLParagraphElement>(null)
  // A card that left takes focus to its neighbour itself; the status line takes it only when no card is left.
  const onDone = (message: string, focusStatus: boolean) => {
    setStatus(message)
    if (focusStatus) statusRef.current?.focus()
  }
  const day = formatDay(todayKey(), { weekday: 'long', month: 'long', day: 'numeric' })

  // The first run has no roster: Today has nothing to show, so the operator builds one first.
  if (accounts !== undefined && accounts.length === 0) return <Navigate to="/setup/accounts" search={{ first: true }} replace />

  return (
    <>
      <PageHeader
        title="Today"
        lead={
          today === undefined ? day : [`${day}.`, waitingLine(waitingOf(today)), listenedLine(today.listened)].filter(Boolean).join(' ')
        }
      />
      <p ref={statusRef} tabIndex={-1} aria-live="polite" className={cn('text-sm outline-none', { 'mb-4': status !== null })}>
        {status}
      </p>
      {today !== undefined && <Alerts today={today} />}
      {/*
        One column under 1280px: the next steps, the lists, then the rail. From 1280px the lists take the
        first column and the next steps head the rail, above how the accounts are doing.
      */}
      <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_20rem] xl:grid-rows-[auto_1fr]">
        {today !== undefined && <NextSteps steps={today.nextSteps} />}
        <div className="min-w-0 space-y-4 xl:col-start-1 xl:row-span-2 xl:row-start-1">
          {today === undefined ? (
            <InboxSkeleton />
          ) : (
            <Inbox today={today} lastVisit={lastVisit} tab={search.tab ?? firstTab(today)} onDone={onDone} />
          )}
        </div>
        {/* It reads its own query, so it shows without waiting for Today's. */}
        <aside aria-label="Pushed lately" className="space-y-4 xl:col-start-2 xl:row-start-2">
          <NotificationList />
        </aside>
      </div>
    </>
  )
}

/** How many of each list wait, as the lead's sentence counts them. */
function waitingOf(today: TodayView): Waiting {
  return { comments: today.comments.total, drafts: today.drafts.total, unread: today.unread.total, switchers: today.switchers.total }
}

/** The lists' place while Today's first answer loads: the tab row and two cards, so nothing jumps when they arrive. */
function InboxSkeleton() {
  return (
    <>
      <Skeleton className="h-10" />
      <Skeleton className="h-64 rounded-xl" />
      <Skeleton className="h-64 rounded-xl" />
    </>
  )
}

/** What only the operator can do, above everything else: the checklist, in amber. */
function Alerts(props: { today: TodayView }) {
  const { checklist } = props.today
  if (checklist.total === 0) return null
  return (
    <div className="mb-6">
      <Alert
        tone="warning"
        title={`${checklist.total} ${plural(checklist.total, 'checklist item waits', 'checklist items wait')} on you`}
        action={
          <LinkButton to="/checklist" size="sm">
            Open the checklist
          </LinkButton>
        }
      >
        {checklist.first === null
          ? 'Steps only you can take: keys and connections.'
          : `First: ${checklist.first}${checklist.total > 1 ? `, and ${checklist.total - 1} more.` : ''}`}
      </Alert>
    </div>
  )
}

/**
 * The three lists that wait on the operator, one tab each; every panel stays
 * mounted, so a half-edited draft survives a tab switch, and a switch keeps
 * the scroll where it is. What arrived since the operator last left Today is
 * marked new.
 */
function Inbox(props: {
  today: TodayView
  lastVisit: number | null
  tab: TodayTab
  onDone: (message: string, focusStatus: boolean) => void
}) {
  const { comments, drafts, unread, switchers } = props.today
  const tabLink = (tab: TodayTab) => ({
    to: '/' as const,
    search: (prev: z.infer<typeof searchSchema>) => ({ ...prev, tab }),
    resetScroll: false,
  })
  const isNew = (at: number | undefined) => props.lastVisit !== null && at !== undefined && at > props.lastVisit
  return (
    <>
      <TabNav
        fit
        label="What waits on you"
        items={[
          { key: 'comments', label: 'Comments', count: comments.total, current: props.tab === 'comments', link: tabLink('comments') },
          {
            key: 'replies',
            label: 'Replies to post',
            short: 'Replies',
            count: drafts.total,
            current: props.tab === 'replies',
            link: tabLink('replies'),
          },
          {
            key: 'unread',
            label: 'Found on the web',
            short: 'On the web',
            count: unread.total,
            current: props.tab === 'unread',
            link: tabLink('unread'),
          },
          {
            key: 'switchers',
            label: 'Stuck with a competitor',
            short: 'Switchers',
            count: switchers.total,
            current: props.tab === 'switchers',
            link: tabLink('switchers'),
          },
        ]}
      />
      <div hidden={props.tab !== 'comments'} className="space-y-3">
        {comments.total === 0 && <Empty>No comment waits for an answer. A new one shows here and on your devices.</Empty>}
        {comments.shown.map((row) => (
          <CommentRow key={row.comment._id} row={row} isNew={isNew(row.comment.heardAt)} onDone={props.onDone} />
        ))}
        {comments.total > comments.shown.length && (
          <p className="text-xs text-ash">
            The {comments.shown.length} closest to going cold; {comments.total - comments.shown.length} more wait after them.
          </p>
        )}
      </div>
      <div hidden={props.tab !== 'replies'} className="space-y-3">
        {drafts.total === 0 && <Empty>No reply draft waits. The listener looks for threads every hour.</Empty>}
        {drafts.shown.map((row) => (
          <ReplyEditor
            key={row.reply._id}
            reply={row.reply}
            place={row.account}
            heading={
              <Link to="/accounts/$accountId/replies" params={{ accountId: row.account._id }} className="hover:underline">
                <AccountLabel account={row.account} />
              </Link>
            }
            isNew={isNew(row.reply.writtenAt)}
            onDone={props.onDone}
          />
        ))}
        {drafts.total > drafts.shown.length && (
          <p className="text-xs text-ash">
            The {drafts.shown.length} fittest and freshest; {drafts.total - drafts.shown.length} more wait on the accounts' replies pages.
          </p>
        )}
      </div>
      <div hidden={props.tab !== 'unread'} className="space-y-3">
        {unread.total === 0 && (
          <Empty>
            Nothing found on the web waits. Once a day the web search looks on Reddit and your forums for people who ask for what your
            product does.
          </Empty>
        )}
        {unread.shown.map((row) => (
          <FoundCard
            key={row.reply._id}
            reply={row.reply}
            place={row.account}
            heading={
              <Link
                to="/accounts/$accountId/replies"
                params={{ accountId: row.account._id }}
                search={{ view: 'unread' }}
                className="hover:underline"
              >
                <AccountLabel account={row.account} />
              </Link>
            }
            isNew={isNew(row.reply.heardAt)}
            onDone={props.onDone}
          />
        ))}
        {unread.total > unread.shown.length && (
          <p className="text-xs text-ash">
            The {unread.shown.length} likeliest customers; {unread.total - unread.shown.length} more wait on the accounts' replies pages.
          </p>
        )}
      </div>
      <div hidden={props.tab !== 'switchers'} className="space-y-3">
        {switchers.total === 0 && (
          <Empty>
            Nobody found stuck with a competitor yet. The listener reads every thread it finds for the competitors in your product profile.
          </Empty>
        )}
        {switchers.shown.map((row) => (
          <SwitcherCard key={row.switcher._id} row={row} isNew={isNew(row.switcher.foundAt)} onDone={props.onDone} />
        ))}
        {switchers.total > switchers.shown.length && (
          <p className="text-xs text-ash">
            The {switchers.shown.length} found last; {switchers.total - switchers.shown.length} more wait after them.
          </p>
        )}
      </div>
    </>
  )
}

/**
 * At most three things worth doing next (core/steps.ts, the comments step
 * left out by core/today.ts since the Comments tab lists them), each linked
 * to where it is done, above the lists on a narrow screen and atop the rail
 * on a wide one. With none, the card is left out: the lead says what waits.
 */
function NextSteps(props: { steps: TodayView['nextSteps'] }) {
  if (props.steps.length === 0) return null
  return (
    <Card title="Next steps" count={props.steps.length} flush className="xl:col-start-2 xl:row-start-1">
      <ol className="divide-y divide-mist">
        {props.steps.map((step) => (
          <li key={`${step.kind}-${step.accountId}`}>
            <NextStepLink step={step} />
          </li>
        ))}
      </ol>
    </Card>
  )
}

type NextStep = TodayView['nextSteps'][number]

/** A next step, linked to the page of the studio where it is done, opened in place. */
function NextStepLink(props: { step: NextStep }) {
  const { step } = props
  const router = useRouter()
  const open = (event: React.MouseEvent) => {
    event.preventDefault()
    void router.navigate({ href: step.url })
  }
  return (
    <a
      href={step.url}
      onClick={open}
      className="flex items-start gap-3 card-x py-3 text-sm outline-none hover:bg-paper-tint focus-visible:bg-paper-tint focus-visible:ring-2 focus-visible:ring-ash focus-visible:ring-inset"
    >
      <span className="min-w-0 flex-1">{step.text}</span>
      <ArrowRightIcon aria-hidden size={14} className="mt-[3px] shrink-0 text-ash" />
    </a>
  )
}
