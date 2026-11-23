import { api } from '@stepradar/convex/_generated/api'
import type { Doc, Id } from '@stepradar/convex/_generated/dataModel'
import { type MemoryKind, type Voice, SELF_PROMOTION_LABELS, communityLabel, accountTitle } from '@stepradar/shared'
import { CaretRightIcon } from '@phosphor-icons/react'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { ChecklistAction, ChecklistCheckbox } from '@/components/checklist-item'
import { AccountFrame } from '@/components/account-frame'
import { AccountSettings, ProfileCard } from '@/components/account-profile'
import { DeleteAccount } from '@/components/delete-account'
import { FinderCard } from '@/components/finder-card'
import { SubredditsCard } from '@/components/subreddits-card'
import { QueuedLine, useQueuedAction } from '@/components/queued-action'
import { JobList, failedJobs } from '@/components/job-list'
import { Alert, Button, Card, CardList, Collapsible, Skeleton } from '@/components/ui'
import { languageName, plural, relativeTime } from '@/lib/format'

export const Route = createFileRoute('/accounts/$accountId')({ component: AccountPage })

type AccountData = NonNullable<FunctionReturnType<typeof api.private.accounts.get>>

function AccountPage() {
  const params = Route.useParams()
  const accountId = params.accountId as Id<'accounts'>
  const data = useQuery(api.private.accounts.get, { accountId })
  const setPaused = useMutation(api.private.accounts.setPaused)
  const [settings, setSettings] = React.useState(false)
  const { state: action, run, busy } = useQueuedAction<'pause'>()

  if (data === null) return <p className="text-ash">This account does not exist.</p>
  const account = data?.account
  return (
    <AccountFrame
      accountId={accountId}
      tab="overview"
      actions={
        account !== undefined && (
          <>
            <Button size="sm" variant="ghost" aria-expanded={settings} onClick={() => setSettings((value) => !value)}>
              {settings ? 'Close settings' : 'Settings'}
            </Button>
            <Button
              size="sm"
              variant={account.paused ? 'primary' : 'destructive'}
              busy={busy('pause')}
              onClick={() =>
                run(
                  'pause',
                  () => setPaused({ accountId, paused: !account.paused }),
                  account.paused ? `${account.name} is working again.` : `${account.name} is paused: nothing runs until you resume.`
                )
              }
            >
              {account.paused ? 'Resume' : 'Pause'}
            </Button>
          </>
        )
      }
    >
      <QueuedLine state={action} className="-mt-2 mb-4 empty:hidden" />
      {data === undefined && <Skeleton className="h-96 rounded-xl" />}
      {data !== undefined && (
        <>
          {settings && <AccountSettings account={data.account} onDone={() => setSettings(false)} />}
          {settings && <DeleteAccount accountId={accountId} title={accountTitle(data.account)} />}
          <Overview data={data} />
        </>
      )}
    </AccountFrame>
  )
}

/**
 * The account at a glance, as cards in two columns: what waits on the
 * operator, the communities met and where customers ask; the account's pages in one line each,
 * the profile and the jobs beside them.
 */
function Overview(props: { data: AccountData }) {
  const { data } = props
  const { account } = data
  return (
    <div className="grid grid-cols-1 items-start gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
      <div className="min-w-0 space-y-6">
        <WaitsOnYou account={account} waiting={data.waiting} />
        <SubredditsCard account={account} />
        <CommunitiesCard account={account} communities={data.communities} />
        <FinderCard accountId={account._id} />
      </div>
      <div className="min-w-0 space-y-6">
        <AtAGlance account={account} replies={data.replies} listening={data.listening} />
        <ProfileCard account={account} />
        <JobsCard jobs={data.jobs} />
      </div>
    </div>
  )
}

/** The account's recent jobs, folded: a failure is the one thing in here worth opening for, so it shows on the closed summary. */
function JobsCard(props: { jobs: AccountData['jobs'] }) {
  if (props.jobs.length === 0) return null
  const failed = failedJobs(props.jobs)
  return (
    <Card>
      <Collapsible
        summary="Recent jobs"
        count={props.jobs.length}
        defaultOpen={failed > 0}
        meta={failed > 0 && <span className="text-signal-red-deep">{failed} failed</span>}
      >
        <JobList jobs={props.jobs} />
      </Collapsible>
    </Card>
  )
}

/**
 * The communities the listener met, each as its platform writes it, with what
 * its rules say of self-promotion and why; nothing until the listener meets
 * one.
 */
function CommunitiesCard(props: { account: Doc<'accounts'>; communities: AccountData['communities'] }) {
  if (props.communities.length === 0) return null
  return (
    <Card title="Communities" count={props.communities.length} description="What each one's rules say of self-promotion." flush>
      <CardList>
        {props.communities.map((community) => (
          <li key={community.name} className="flex items-baseline justify-between gap-3 text-sm">
            <span className="truncate font-medium">{communityLabel(props.account.platform, community.name)}</span>
            <span className="shrink-0 text-xs text-ash" title={community.reason}>
              {SELF_PROMOTION_LABELS[community.selfPromotion]}
            </span>
          </li>
        ))}
      </CardList>
    </Card>
  )
}

/**
 * The account's own pages, each with the one line that says whether it is
 * worth opening now: what waits in the replies, the rules and facts the
 * account keeps, and its voice.
 */
function AtAGlance(props: { account: Doc<'accounts'>; replies: AccountData['replies']; listening: AccountData['listening'] }) {
  const accountId = props.account._id
  return (
    <Card title="At a glance" flush>
      <ul className="divide-y divide-mist text-sm">
        <PageRow to="/accounts/$accountId/replies" accountId={accountId} label="Replies">
          <RepliesLine replies={props.replies} />
        </PageRow>
        <ListeningRow accountId={accountId} listening={props.listening} />
        <PageRow to="/accounts/$accountId/memory" accountId={accountId} label="Rules and facts">
          <MemoryLine accountId={accountId} />
        </PageRow>
        <PageRow to="/accounts/$accountId/voice" accountId={accountId} label="Voice">
          {props.account.voice ? voiceSummary(props.account.voice) : 'Not learned: the writer keeps the account’s tone'}
        </PageRow>
      </ul>
    </Card>
  )
}

/** One of the account's pages in a row; `view` opens the replies page on one of its lists. */
function PageRow(props: {
  to: '/accounts/$accountId/replies' | '/accounts/$accountId/memory' | '/accounts/$accountId/voice'
  view?: 'dropped'
  accountId: Id<'accounts'>
  label: string
  children: React.ReactNode
}) {
  return (
    <li>
      <Link
        to={props.to}
        params={{ accountId: props.accountId }}
        search={props.view === undefined ? undefined : { view: props.view }}
        className="group card-x flex items-baseline gap-3 py-2.5 outline-none hover:bg-paper-tint focus-visible:bg-paper-tint"
      >
        <span className="w-28 shrink-0 font-medium">{props.label}</span>
        <span className="min-w-0 flex-1 text-right text-xs text-ash">{props.children}</span>
        <CaretRightIcon aria-hidden size={12} className="shrink-0 self-center text-smoke group-hover:text-ink" />
      </Link>
    </li>
  )
}

/**
 * What the listener did last, in one row: what its last sweep read and kept,
 * or why it did nothing or failed, and how many threads it dropped this week,
 * which open on the replies page with why.
 */
function ListeningRow(props: { accountId: Id<'accounts'>; listening: AccountData['listening'] }) {
  const { listen, droppedThisWeek } = props.listening
  return (
    <PageRow to="/accounts/$accountId/replies" view="dropped" accountId={props.accountId} label="Listening">
      {listen === null && 'Not listened yet'}
      {listen !== null && <SweepLine sweep={listen} />}
      {droppedThisWeek > 0 && (
        <span className="tabular">
          {' · '}
          {droppedThisWeek} dropped this week
        </span>
      )}
    </PageRow>
  )
}

/** The last sweep in words: when, and what it read and kept, or why it did nothing (amber) or failed (red). */
function SweepLine(props: { sweep: NonNullable<AccountData['listening']['listen']> }) {
  const { sweep } = props
  const when = relativeTime(sweep.at)
  if (sweep.status === 'failed') return <span className="text-signal-red-deep">Failed {when}</span>
  if (sweep.outcome.kind === 'skipped')
    return (
      <span className="text-alert-amber-deep">
        Did nothing {when}: {sweep.outcome.why}
      </span>
    )
  if (sweep.outcome.kind === 'did') return <>{`${when}: ${sweep.outcome.line}`}</>
  return <>Listened {when}</>
}

/** What waits for the operator, in amber like every other count that waits on them, and today's budget. */
function RepliesLine(props: { replies: AccountData['replies'] }) {
  const replies = props.replies
  if (replies.budget === 0) return <>Off: the budget is 0</>
  return (
    <>
      {replies.waiting > 0 && <span className="tabular text-alert-amber-deep">{replies.waiting} waiting · </span>}
      {replies.beingWritten > 0 && <span className="tabular">{replies.beingWritten} being written · </span>}
      <span className="tabular">
        {replies.draftedToday} of {replies.budget} drafted today
      </span>
    </>
  )
}

/** How many rules and facts the account keeps. */
function MemoryLine(props: { accountId: Id<'accounts'> }) {
  const memory = useQuery(api.private.memory.list, { accountId: props.accountId })
  if (memory === undefined) return <Skeleton className="ml-auto h-3 w-32" />
  if (memory === null) return null
  const active = memory.filter((entry) => entry.status === 'active')
  const count = (kind: MemoryKind, one: string, other: string) => {
    const n = active.filter((entry) => entry.kind === kind).length
    return n === 0 ? [] : [`${n} ${plural(n, one, other)}`]
  }
  const counts = [...count('rule', 'rule', 'rules'), ...count('fact', 'fact', 'facts')]
  return <>{counts.length === 0 ? 'Nothing kept yet' : counts.join(', ')}</>
}

/** The voice row: how many posts it was learned from and the language it writes in. */
function voiceSummary(voice: Voice): string {
  const name = languageName(voice.language)
  // A tag the browser cannot name still says which language it is, so it shows as written.
  const language = name === null ? voice.language : name
  return `Learned from ${voice.sampleSize} posts, ${language}`
}

/**
 * What waits on the operator for this account (core `waitingOn`): the
 * replies to post, the comments no draft is coming for, and the open
 * checklist items.
 */
function WaitsOnYou(props: { account: Doc<'accounts'>; waiting: AccountData['waiting'] }) {
  const { replyDrafts, unansweredComments, checklist } = props.waiting
  const count = replyDrafts + unansweredComments + checklist.length
  if (count === 0) {
    return (
      <Alert tone="success" title="Nothing waits on you">
        {props.account.name} is working on its own.
      </Alert>
    )
  }
  return (
    <Card title="Waits on you" count={count} flush>
      <CardList>
        {replyDrafts > 0 && (
          <li>
            <Link to="/accounts/$accountId/replies" params={{ accountId: props.account._id }} className="font-medium hover:underline">
              <span className="tabular">{replyDrafts}</span> {plural(replyDrafts, 'reply', 'replies')} to post
            </Link>
          </li>
        )}
        {unansweredComments > 0 && (
          <li>
            {/* Replies are off for the account, so no draft is coming: the operator answers on Today in their own words. */}
            <Link to="/" search={{ tab: 'comments' }} className="font-medium hover:underline">
              <span className="tabular">{unansweredComments}</span> {plural(unansweredComments, 'comment', 'comments')} to answer yourself
            </Link>
          </li>
        )}
        {checklist.map((item) => (
          <ChecklistRow key={item._id} item={item} />
        ))}
      </CardList>
    </Card>
  )
}

function ChecklistRow(props: { item: Pick<Doc<'checklistItems'>, '_id' | 'accountId' | 'title' | 'why' | 'action' | 'createdAt'> }) {
  return (
    <li className="flex items-start gap-2.5">
      <ChecklistCheckbox item={props.item} className="mt-1 size-3.5" />
      <div className="min-w-0 flex-1">
        <p className="leading-snug font-medium">{props.item.title}</p>
        {/* Two lines are enough to know what to do; the Checklist page has the rest. */}
        <p className="mt-0.5 line-clamp-2 text-xs text-ash" title={props.item.why}>
          {props.item.why}
        </p>
        {props.item.action && (
          <div className="mt-2 flex gap-2">
            <ChecklistAction item={props.item} />
          </div>
        )}
      </div>
    </li>
  )
}
