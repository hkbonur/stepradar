import { api } from '@stepradar/convex/_generated/api'
import { Link, createFileRoute } from '@tanstack/react-router'
import type { FunctionReturnType } from 'convex/server'
import { z } from 'zod'
import { BackToList, ItemRows, ListDetail, shownTabs, usePageActions } from '@/components/list-detail'
import { ProspectDetail, prospectRowMeta, type Prospect } from '@/components/prospect-card'
import { SegmentsSection } from '@/components/prospect-segments'
import { Count, PagePane, PageHeader, Skeleton, tabClass } from '@/components/ui'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'

/** The clock steps every half minute: a pass waits on the extension, then reads for a few minutes. */
const CLOCK_MS = 30_000

type View = FunctionReturnType<typeof api.private.prospects.list>

const TABS = [
  { tab: 'new', label: 'To write to' },
  { tab: 'contacted', label: 'Written to' },
  { tab: 'closed', label: 'Let go' },
  { tab: 'segments', label: 'Segments' },
] as const
type Tab = (typeof TABS)[number]['tab']
const STATUS_TABS = ['new', 'contacted'] as const

/** The tab and the open prospect, in the address, so a reload or a link keeps them. */
const searchSchema = z.object({ tab: z.enum(TABS.map((entry) => entry.tab)).optional(), id: z.string().optional() })

export const Route = createFileRoute('/prospects')({ component: ProspectsPage, validateSearch: searchSchema })

/** Whether a prospect sits under a tab: its status, or let go and said no together. */
function inTab(prospect: Prospect, tab: Tab): boolean {
  if (tab === 'closed') return prospect.status.kind === 'let_go' || prospect.status.kind === 'said_no'
  return prospect.status.kind === tab
}

/**
 * Prospects (ADR 0020): organizations whose own site shows the work that
 * brings the problem the product solves. A tab per status with its count,
 * the prospects of the tab as a list beside the open one, with who to write
 * to and the one email the writer drafts when asked; the segments, with
 * Find prospects on each, on a tab of their own.
 */
function ProspectsPage() {
  const search = Route.useSearch()
  const now = useNow(CLOCK_MS)
  const view = useStableQuery(api.private.prospects.list, { now: Math.floor(now / CLOCK_MS) * CLOCK_MS })
  const count = (one: Tab) => view?.prospects.filter((prospect) => inTab(prospect, one)).length ?? 0
  // With no segment yet the page starts on the segments tab, else on the first status that holds something.
  const tab: Tab =
    search.tab ?? (view !== undefined && view.segments.length === 0 ? 'segments' : (STATUS_TABS.find((one) => count(one) > 0) ?? 'new'))
  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <PageHeader
        title="Prospects"
        tabs={shownTabs(TABS, tab, (entry) => (entry.tab === 'segments' ? null : count(entry.tab))).map((entry) => (
          <Link
            key={entry.tab}
            to="/prospects"
            search={{ tab: entry.tab }}
            aria-current={entry.current ? 'true' : undefined}
            className={tabClass(entry.current)}
          >
            {entry.label}
            {entry.count !== null && <Count value={entry.count} />}
          </Link>
        ))}
      />
      {view === undefined ? (
        <div className="p-6">
          <Skeleton className="h-40" />
        </div>
      ) : tab === 'segments' ? (
        <PagePane>
          <SegmentsSection view={view} />
        </PagePane>
      ) : (
        <ProspectTab view={view} tab={tab} id={search.id} />
      )}
    </div>
  )
}

function ProspectTab(props: { view: View; tab: Exclude<Tab, 'segments'>; id: string | undefined }) {
  const prospects = props.view.prospects.filter((prospect) => inTab(prospect, props.tab))
  const segmentOf = (prospect: Prospect) => props.view.segments.find((one) => one._id === prospect.segmentId) ?? null
  const chosen = prospects.find((prospect) => prospect._id === props.id)
  const open = chosen ?? prospects[0]
  const page = usePageActions()
  return (
    <>
      {page.line}
      <ListDetail
        label="Prospects"
        chosen={chosen !== undefined}
        list={
          <ItemRows
            to="/prospects"
            rows={prospects.map((prospect) => ({
              id: prospect._id,
              title: prospect.name,
              meta: prospectRowMeta(prospect, segmentOf(prospect)),
            }))}
            open={open === undefined ? null : { id: open._id, chosen: chosen !== undefined }}
            empty={
              props.view.prospects.length === 0
                ? 'No prospects yet: organizations whose work brings the problem your product solves, found on their own sites. Find prospects on a segment searches Google for them.'
                : 'None here.'
            }
          />
        }
        detail={
          open !== undefined && (
            <>
              <BackToList to="/prospects">Every prospect</BackToList>
              <ProspectDetail
                key={open._id}
                prospect={open}
                segment={segmentOf(open)}
                nextMessageAt={props.view.nextMessageAt}
                actions={page.actions}
                titleId={`${open._id}-title`}
              />
            </>
          )
        }
      />
    </>
  )
}
