import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { accountInWords } from '@stepradar/shared'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { z } from 'zod'
import { BlockerRow, ItemRow, KIND_LABELS, KIND_GROUPS } from '@/components/inbox-list'
import { ListDetail, SaidLine, shownTabs, type OpenRow, type Said } from '@/components/list-detail'
import { OpenItem } from '@/components/open-item'
import { Pointers } from '@/components/pointers'
import { QuietInbox } from '@/components/quiet-inbox'
import type { ItemActions } from '@/components/open-item-parts'
import { Count, Empty, PageHeader, Skeleton, tabClass } from '@/components/ui'
import { errorMessage } from '@/lib/errors'
import { useInbox, type Inbox, type InboxItem } from '@/lib/use-inbox'
import { useNow } from '@/lib/use-now'
import { useUndoWindow } from '@/lib/use-undo-window'

const KINDS = ['reply', 'comment', 'switcher', 'backlink', 'prospect'] as const
type Kind = (typeof KINDS)[number]

/** The filters and the open item, in the address, so a reload or a link keeps them. */
const searchSchema = z.object({ kind: z.enum(KINDS).optional(), account: z.string().optional(), item: z.string().optional() })
type Search = z.infer<typeof searchSchema>

export const Route = createFileRoute('/')({ component: InboxPage, validateSearch: searchSchema })

/** The bar's tabs: everything, then each kind under the name its group has in the list. */
const CHIPS: { tab: Kind | undefined; label: string }[] = [
  { tab: undefined, label: 'All' },
  ...KINDS.map((kind) => ({ tab: kind, label: KIND_GROUPS[kind] })),
]

/**
 * The inbox (DESIGN.md, Inbox; CONTEXT.md, "Inbox"): what waits on the
 * operator across every account. The bar's tabs count it by kind and the
 * account select filters it, each blocker is a strip under the bar, the list
 * groups each item under its kind, with the pointers at its foot, and the open item sits beside it (`?item=`, the first one by default). After an
 * action the next item opens. On a narrow screen the list and the item stack:
 * the item opens over the list, with a way back.
 */
function InboxPage() {
  const search = Route.useSearch()
  const navigate = useNavigate({ from: '/' })
  const accounts = useQuery(api.private.accounts.list, {})
  const inbox = useInbox()
  const now = useNow(60_000)
  // The items waiting for Undo, or sent and not yet gone from the list: hidden until then, or put back.
  const [hidden, setHidden] = React.useState<readonly string[]>([])
  const [said, setSaid] = React.useState<Said>({ kind: 'none' })
  const [arrived, setArrived] = React.useState<string | null>(null)
  // The item open, and the ones that followed it in the list when it opened, nearest first: what opens after it.
  const [shown, setShown] = React.useState<{ id: string; after: string[] } | null>(null)
  const undoWindow = useUndoWindow()

  const accountId = accounts?.find((account) => account._id === search.account)?._id ?? null
  const filtered = search.kind !== undefined || accountId !== null
  const ofAccount = (inbox?.items ?? []).filter(
    (item) => (accountId === null || item.account?._id === accountId) && !hidden.includes(item.id)
  )
  // Grouped by kind in the list's order, each group as the backend sorted it, so what opens next is what shows next.
  const visible = KINDS.flatMap((kind) =>
    ofAccount.filter((item) => item.kind === kind && (search.kind === undefined || item.kind === search.kind))
  )
  const chosen = visible.find((item) => item.id === search.item)
  // On a wide screen the first item opens by default, and stays open while the list moves under it (a copied draft waits a
  // week, so it sorts later); on a narrow screen only what the operator opened takes the page.
  const open = chosen ?? visible.find((item) => item.id === shown?.id) ?? visible[0]
  if (open !== undefined && open.id !== shown?.id) {
    const index = visible.indexOf(open)
    const after = [...visible.slice(index + 1), ...visible.slice(0, index).reverse()]
    setShown({ id: open.id, after: after.map((item) => item.id) })
  }

  /**
   * Opens what came after `fromId` in the list as it stood when it opened, else the one before it, else the first
   * left: copying a draft or opening its thread lets it wait a week, which moves it down the list under the operator.
   */
  const openNext = (fromId: string) => {
    const left = new Set<string>(visible.map((item) => item.id))
    const order = shown?.id === fromId ? shown.after : visible.map((item) => item.id)
    const next = order.find((id) => id !== fromId && left.has(id)) ?? visible.find((item) => item.id !== fromId)?.id
    setArrived(next ?? null)
    void navigate({ search: (prev: Search) => ({ ...prev, item: next }), resetScroll: false })
  }
  const actionsFor = (item: InboxItem): ItemActions => ({
    done: (message, leaves) => {
      setSaid({ kind: 'said', message, failed: false })
      if (leaves) openNext(item.id)
    },
    later: (message, send) => {
      openNext(item.id)
      const show = () => setHidden((current) => current.filter((id) => id !== item.id))
      setHidden((current) => [...current, item.id])
      setSaid({ kind: 'undo', message, id: item.id })
      undoWindow.start(() => {
        send().then(show, (caught: unknown) => {
          show()
          setSaid({ kind: 'said', message: errorMessage(caught), failed: true })
        })
        setSaid((current) => (current.kind === 'undo' && current.id === item.id ? { kind: 'said', message, failed: false } : current))
      })
    },
  })
  const undo = (id: string) => {
    undoWindow.undo()
    setHidden((current) => current.filter((hiddenId) => hiddenId !== id))
    setSaid({ kind: 'none' })
    setArrived(id)
    void navigate({ search: (prev: Search) => ({ ...prev, item: id }), resetScroll: false })
  }

  return (
    <div className="flex min-h-dvh flex-col lg:h-dvh">
      <InboxHeader
        inbox={inbox}
        items={ofAccount}
        search={search}
        accounts={accounts ?? []}
        accountId={accountId}
        itemOpen={chosen !== undefined}
      />
      {/* What only the operator can do, a strip each under the bar, before anything else on the page. */}
      {inbox !== undefined && inbox.blockers.length > 0 && (
        <ul aria-label="Only you can do these" className="flex shrink-0 flex-col">
          {inbox.blockers.map((blocker) => (
            <BlockerRow key={blockerKey(blocker)} blocker={blocker} />
          ))}
        </ul>
      )}
      <SaidLine said={said} onUndo={undo} />
      {inbox === undefined && <InboxSkeleton />}
      {inbox !== undefined && inbox.count === 0 && (
        <div className="flex-1 px-4 py-8 sm:px-10">
          <QuietInbox lastSweep={inbox.status.lastSweep} now={now} />
        </div>
      )}
      {inbox !== undefined && inbox.count > 0 && (
        <ListDetail
          label="What waits on you"
          chosen={chosen !== undefined}
          list={
            <>
              <InboxList
                visible={visible}
                open={open === undefined ? null : { id: open.id, chosen: chosen !== undefined }}
                kind={search.kind}
                filtered={filtered}
                blocked={inbox.blockers.length > 0}
                now={now}
              />
              {/* Beside the open item; when only blockers wait the quiet inbox takes the pane, and says them itself. */}
              {open !== undefined && <Pointers now={now} as="section" />}
            </>
          }
          detail={
            open === undefined ? (
              // Only blockers wait: what Stepradar is doing takes the pane beside them.
              !filtered && <QuietInbox lastSweep={inbox.status.lastSweep} now={now} />
            ) : (
              <OpenItem key={open.id} item={open} focus={arrived === open.id} actions={actionsFor(open)} session={inbox.status.session} />
            )
          }
        />
      )}
    </div>
  )
}

/**
 * The page's bar: "Inbox", a tab per kind with its count, and the account filter at the right. All beside the one
 * kind that holds something would name the same list twice, so the tabs wait for a second kind.
 */
function InboxHeader(props: {
  inbox: Inbox | undefined
  items: InboxItem[]
  search: Search
  accounts: FunctionReturnType<typeof api.private.accounts.list>
  accountId: Id<'accounts'> | null
  itemOpen: boolean
}) {
  const navigate = useNavigate({ from: '/' })
  const selectId = React.useId()
  const count = (kind: Kind | undefined) => props.items.filter((item) => kind === undefined || item.kind === kind).length
  const tabs = shownTabs(CHIPS, props.search.kind, (chip) => count(chip.tab))
  const choice = props.search.kind !== undefined || tabs.length > 2
  return (
    <PageHeader
      title="Inbox"
      // "Inbox (3) · Stepradar", so a background tab says how much waits.
      tabTitle={props.inbox === undefined || props.inbox.count === 0 ? 'Inbox' : `Inbox (${props.inbox.count})`}
      itemOpen={props.itemOpen}
      tabs={
        props.inbox !== undefined &&
        choice &&
        tabs.map((chip) => (
          <Link
            key={chip.label}
            to="/"
            search={(prev: Search) => ({ ...prev, kind: chip.tab, item: undefined })}
            aria-current={chip.current ? 'true' : undefined}
            className={tabClass(chip.current)}
          >
            {chip.label}
            {chip.count !== null && <Count value={chip.count} />}
          </Link>
        ))
      }
    >
      {/* Only with more than one account is there anything to filter by. */}
      {props.accounts.length > 1 && (
        <>
          <label htmlFor={selectId} className="sr-only">
            Account
          </label>
          <select
            id={selectId}
            value={props.accountId ?? ''}
            onChange={(event) =>
              void navigate({
                search: (prev: Search) => ({
                  ...prev,
                  account: event.target.value === '' ? undefined : event.target.value,
                  item: undefined,
                }),
              })
            }
            className="h-[26px] max-w-56 rounded-md border border-fog bg-paper px-2 text-xs text-graphite outline-none hover:bg-paper-warm focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:h-11"
          >
            <option value="">All accounts</option>
            {props.accounts.map((account) => (
              <option key={account._id} value={account._id}>
                {accountInWords(account)}
              </option>
            ))}
          </select>
        </>
      )}
    </PageHeader>
  )
}

/** The list pane: what waits, under a name per kind (the tab names it under a kind's own), or one line when nothing does. */
function InboxList(props: {
  visible: InboxItem[]
  open: OpenRow
  kind: Kind | undefined
  filtered: boolean
  blocked: boolean
  now: number
}) {
  const { filtered } = props
  if (props.visible.length === 0) {
    return (
      <div className="p-3">
        <Empty
          action={
            filtered && (
              <Link to="/" search={{}} className="text-[13px] font-medium text-accent hover:underline">
                Show everything
              </Link>
            )
          }
        >
          {emptyLine(props.kind, filtered, props.blocked)}
        </Empty>
      </div>
    )
  }
  return KINDS.map((kind) => {
    const items = props.visible.filter((item) => item.kind === kind)
    if (items.length === 0) return null
    return (
      <section key={kind} aria-label={KIND_GROUPS[kind]} className="flex flex-col gap-px pb-2">
        {props.kind === undefined && (
          <h2 aria-hidden className="eyebrow px-3 pt-2 pb-1">
            {KIND_GROUPS[kind]}
          </h2>
        )}
        <ul className="flex flex-col gap-px">
          {items.map((item) => (
            <ItemRow key={item.id} item={item} open={props.open} now={props.now} />
          ))}
        </ul>
      </section>
    )
  })
}

/** One key per blocker: a job's, an account's, a competitor community's, or the one session, extension or backlink pass blocker. */
function blockerKey(blocker: Inbox['blockers'][number]): string {
  if (blocker.kind === 'job') return blocker.jobId
  if (blocker.kind === 'subreddits' || blocker.kind === 'unreadable') return `${blocker.kind}-${blocker.accountId}`
  if (blocker.kind === 'community') return `community-${blocker.site}`
  return blocker.kind
}

/** What the list says when no item shows: under a filter, under blockers, or with nothing at all. */
function emptyLine(kind: Kind | undefined, filtered: boolean, blocked: boolean): string {
  if (filtered) return `No ${kind === undefined ? 'item' : KIND_LABELS[kind].toLowerCase()} waits here.`
  if (blocked) return 'Nothing else waits on you. Once what is above is cleared, what Stepradar finds shows here.'
  return 'Nothing waits on you. Stepradar looks for threads every hour; what it finds shows here.'
}

function InboxSkeleton() {
  return (
    <div aria-hidden className="flex flex-1 flex-col gap-3 p-4 lg:flex-row">
      <div className="flex flex-col gap-2 lg:w-[22.5rem]">
        <Skeleton className="h-12 rounded-lg" />
        <Skeleton className="h-12 rounded-lg" />
        <Skeleton className="h-12 rounded-lg" />
      </div>
      <Skeleton className="h-80 flex-1 rounded-[10px]" />
    </div>
  )
}
