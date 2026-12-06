import { api } from '@stepradar/convex/_generated/api'
import { Link, createFileRoute } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import { z } from 'zod'
import { AffiliateProgramCard } from '@/components/affiliate-program'
import { BacklinkDetail, BacklinkPassLines, FindButton, backlinkRowMeta, type BacklinksView } from '@/components/backlink-list'
import type { Backlink } from '@/components/backlink-parts'
import { BackToList, ItemRows, ListDetail, shownTabs, usePageActions } from '@/components/list-detail'
import { Count, PagePane, PageHeader, Skeleton, tabClass } from '@/components/ui'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'
import { BacklinkSearchesCard } from '@/components/backlink-searches'

/** The clock steps every half minute: a pass waits on the extension, then reads for a few minutes. */
const CLOCK_MS = 30_000

/** The tabs: each status in the order the operator works them, the closed ones together, then how it finds and writes. */
const TABS = [
  { tab: 'new', label: 'To write to' },
  { tab: 'contacted', label: 'Written to' },
  { tab: 'lost', label: 'Lost' },
  { tab: 'live', label: 'Live' },
  { tab: 'closed', label: 'Let go' },
  { tab: 'searches', label: 'Searches' },
] as const
type Tab = (typeof TABS)[number]['tab']
const STATUS_TABS = ['new', 'contacted', 'lost', 'live'] as const

/** The tab and the open backlink, in the address, so a reload or a link keeps them. */
const searchSchema = z.object({ tab: z.enum(TABS.map((entry) => entry.tab)).optional(), id: z.string().optional() })

export const Route = createFileRoute('/backlinks')({ component: BacklinksPage, validateSearch: searchSchema })

/** Whether a backlink sits under a tab: its status, or let go and said no together. */
function inTab(backlink: Backlink, tab: Tab): boolean {
  if (tab === 'closed') return backlink.status.kind === 'let_go' || backlink.status.kind === 'said_no'
  return backlink.status.kind === tab
}

/**
 * Backlinks (ADR 0014; DESIGN.md, Backlinks): pages on other sites whose
 * readers may need the sponsor. A tab per status with its count and Find
 * backlinks in the bar, the backlinks of the tab as a list beside the open
 * one, and the backlink searches and the affiliate program on a tab of
 * their own, which the passes and the messages read.
 */
function BacklinksPage() {
  const search = Route.useSearch()
  const workspace = useQuery(api.private.workspace.get, {})
  const now = useNow(CLOCK_MS)
  const view = useStableQuery(api.private.backlinks.list, { now: Math.floor(now / CLOCK_MS) * CLOCK_MS })
  // The root sends a first run to the setup, so this page never shows without a workspace.
  if (workspace === null) return null
  const count = (one: Tab) => view?.backlinks.filter((backlink) => inTab(backlink, one)).length ?? 0
  // With no backlink search saved the page starts on the searches tab, else on the first status that holds something.
  const tab: Tab =
    search.tab ?? ((workspace?.backlinkSearches ?? []).length === 0 ? 'searches' : (STATUS_TABS.find((one) => count(one) > 0) ?? 'new'))
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <PageHeader
        title="Backlinks"
        tabs={shownTabs(TABS, tab, (entry) => (entry.tab === 'searches' ? null : count(entry.tab))).map((entry) => (
          <Link
            key={entry.tab}
            to="/backlinks"
            search={{ tab: entry.tab }}
            aria-current={entry.current ? 'true' : undefined}
            className={tabClass(entry.current)}
          >
            {entry.label}
            {entry.count !== null && <Count value={entry.count} />}
          </Link>
        ))}
      >
        {view !== undefined && <FindButton view={view} />}
      </PageHeader>
      {view === undefined || workspace === undefined ? (
        <div className="p-6">
          <Skeleton className="h-40" />
        </div>
      ) : tab === 'searches' ? (
        <PagePane>
          <BacklinkSearchesCard saved={workspace.backlinkSearches ?? []} />
          <AffiliateProgramCard saved={workspace.affiliateProgram} sponsorUrl={workspace.sponsorUrl} />
        </PagePane>
      ) : (
        <BacklinkTab view={view} tab={tab} id={search.id} sponsorName={workspace.sponsorName} />
      )}
    </div>
  )
}

function BacklinkTab(props: { view: BacklinksView; tab: Exclude<Tab, 'searches'>; id: string | undefined; sponsorName: string }) {
  const backlinks = props.view.backlinks.filter((backlink) => inTab(backlink, props.tab))
  const chosen = backlinks.find((backlink) => backlink._id === props.id)
  const open = chosen ?? backlinks[0]
  const page = usePageActions()
  return (
    <>
      {page.line}
      <ListDetail
        label="Backlinks"
        chosen={chosen !== undefined}
        list={
          <>
            <ItemRows
              to="/backlinks"
              rows={backlinks.map((backlink) => ({ id: backlink._id, title: backlink.title, meta: backlinkRowMeta(backlink) }))}
              open={open === undefined ? null : { id: open._id, chosen: chosen !== undefined }}
              empty={
                props.view.backlinks.length === 0
                  ? 'No backlinks yet. Find backlinks searches Google, signed out, for your backlink searches and reads what it finds.'
                  : 'None here.'
              }
            />
            <BacklinkPassLines view={props.view} />
          </>
        }
        detail={
          open !== undefined && (
            <>
              <BackToList to="/backlinks">Every backlink</BackToList>
              <BacklinkDetail
                key={open._id}
                backlink={open}
                sponsorName={props.sponsorName}
                nextMessageAt={props.view.nextMessageAt}
                titleId={`${open._id}-title`}
                actions={page.actions}
              />
            </>
          )
        }
      />
    </>
  )
}
