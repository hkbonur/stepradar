import { api } from '@stepradar/convex/_generated/api'
import { handleOf, isFeedPlatform, placeOf, type Platform } from '@stepradar/shared'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { z } from 'zod'
import { CommunitiesTab, communityChosen } from '@/components/account-communities'
import { AccountHeader } from '@/components/account-header'
import { ProfileCard } from '@/components/account-profile'
import { AccountSearches } from '@/components/account-searches'
import { DroppedCard, PassedCard, PostedCard } from '@/components/account-threads'
import { SaidLine, shownTabs } from '@/components/list-detail'
import { MemoryCard } from '@/components/memory-card'
import { queuedSaid, useQueuedAction } from '@/components/queued-action'
import { Count, Empty, PageBody, PagePane, Skeleton, tabClass } from '@/components/ui'
import { listeningWords } from '@/components/where-it-listens'
import { usePageTitle } from '@/lib/use-page-title'

const TABS = ['communities', 'searches', 'posted', 'read', 'passed', 'writes'] as const
type Tab = (typeof TABS)[number]

/** The tab, and under Subreddits or Categories the open community by name or the subreddits' form, in the address. */
const searchSchema = z.object({ tab: z.enum(TABS).optional(), community: z.string().optional(), edit: z.boolean().optional() })

export const Route = createFileRoute('/accounts/$accountId')({ component: AccountPage, validateSearch: searchSchema })

type Account = NonNullable<FunctionReturnType<typeof api.private.accounts.get>>

/**
 * The account's tabs, in the order the operator reads them: where it
 * listens (its communities, which a feed has none of, and its site's
 * searches, which a forum has none of), what it posted, what it read and
 * kept nobody from, what Claude passed on, then how it writes.
 */
function tabsOf(platform: Platform): { tab: Tab; label: string }[] {
  return [
    ...(isFeedPlatform(platform) ? [] : [{ tab: 'communities', label: platform === 'reddit' ? 'Subreddits' : 'Categories' } as const]),
    ...(platform === 'forum' ? [] : [{ tab: 'searches', label: 'Searches' } as const]),
    { tab: 'posted', label: 'Posted' },
    { tab: 'read', label: 'Nobody found' },
    { tab: 'passed', label: 'Passed on' },
    { tab: 'writes', label: 'How it writes' },
  ]
}

/**
 * One account's page (DESIGN.md, Account page). The bar says who it is with
 * what waits in the inbox for it, the tabs, Listen now, Pause and the menu
 * that deletes it. Under it, one tab at a time: its communities as a list
 * beside the open one, its searches, what it posted, the threads it read and
 * did not keep, the ones Claude passed on, and how it writes (its profile,
 * rules and facts).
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
  return <AccountTabs data={data} />
}

function AccountTabs(props: { data: Account }) {
  const { account, communities } = props.data
  const search = Route.useSearch()
  const queued = useQueuedAction<string>()
  const posted = useQuery(api.private.posted.forAccount, { accountId: account._id })
  const dropped = useQuery(api.private.replies.dropped, { accountId: account._id })
  const passed = useQuery(api.private.replies.passed, { accountId: account._id })
  const place = placeOf(account)
  const tabs = tabsOf(account.platform)
  // The page starts where the account listens, and so does a tab the address names that this platform has none of.
  const tab = tabs.find((entry) => entry.tab === search.tab)?.tab ?? (isFeedPlatform(account.platform) ? 'searches' : 'communities')
  const counts: Record<Tab, number | null> = {
    communities: communities.length,
    searches: null,
    posted: posted?.replies.length ?? 0,
    read: dropped?.length ?? 0,
    passed: passed?.length ?? 0,
    writes: null,
  }
  const chosen = tab === 'communities' ? communityChosen(account, communities, search) : undefined
  const body = () => {
    switch (tab) {
      case 'communities':
        return <CommunitiesTab account={account} communities={communities} offered={props.data.offered} chosen={chosen} queued={queued} />
      case 'searches':
        return (
          <PagePane>
            {isFeedPlatform(account.platform) && <p className="max-w-[65ch] text-[13px] text-ash">{listeningWords(place)}</p>}
            {place.platform !== 'forum' && <AccountSearches account={account} site={place.platform} asked={props.data.asked} />}
          </PagePane>
        )
      case 'posted':
        return <PagePane>{posted ? <PostedCard account={account} posted={posted} /> : <Skeleton className="h-32 rounded-xl" />}</PagePane>
      case 'read':
        return (
          <PagePane>{dropped ? <DroppedCard account={account} dropped={dropped} /> : <Skeleton className="h-32 rounded-xl" />}</PagePane>
        )
      case 'passed':
        return <PagePane>{passed ? <PassedCard account={account} passed={passed} /> : <Skeleton className="h-32 rounded-xl" />}</PagePane>
      case 'writes':
        return (
          <PagePane>
            <ProfileCard account={account} />
            <MemoryCard accountId={account._id} />
          </PagePane>
        )
    }
  }
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <AccountHeader
        account={account}
        working={props.data.working}
        itemOpen={chosen !== undefined}
        queued={queued}
        tabs={shownTabs(tabs, tab, (entry) => counts[entry.tab]).map((entry) => (
          <Link
            key={entry.tab}
            to="/accounts/$accountId"
            params={{ accountId: account._id }}
            search={{ tab: entry.tab }}
            aria-current={entry.current ? 'true' : undefined}
            className={tabClass(entry.current)}
          >
            {entry.label}
            {entry.count !== null && <Count value={entry.count} />}
          </Link>
        ))}
      />
      <SaidLine said={queuedSaid(queued.state)} />
      {body()}
    </div>
  )
}
