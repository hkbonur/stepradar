import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { accountInWords } from '@stepradar/shared'
import { Link, createFileRoute, useNavigate } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { z } from 'zod'
import { BlockerRow, ItemRow, KIND_LABELS } from '@/components/inbox-list'
import { ActivityFeed } from '@/components/activity-feed'
import { OpenItem } from '@/components/open-item'
import { QuietInbox } from '@/components/quiet-inbox'
import type { ItemActions } from '@/components/open-item-parts'
import { Button, Empty, Skeleton } from '@/components/ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { useInbox, type Inbox, type InboxItem } from '@/lib/use-inbox'
import { useNow } from '@/lib/use-now'
import { usePageTitle } from '@/lib/use-page-title'
import { useUndoWindow } from '@/lib/use-undo-window'

const KINDS = ['reply', 'comment', 'switcher', 'backlink', 'prospect'] as const
type Kind = (typeof KINDS)[number]

/** The filters and the open item, in the address, so a reload or a link keeps them. */
const searchSchema = z.object({ kind: z.enum(KINDS).optional(), account: z.string().optional(), item: z.string().optional() })
type Search = z.infer<typeof searchSchema>

export const Route = createFileRoute('/')({ component: InboxPage, validateSearch: searchSchema })

/** The filter chips, in the order the list's kinds are named. */
const CHIPS: { kind: Kind | undefined; label: string }[] = [
  { kind: undefined, label: 'All' },
  { kind: 'reply', label: 'Replies' },
  { kind: 'comment', label: 'Comments' },
  { kind: 'switcher', label: 'Switchers' },
  { kind: 'backlink', label: 'Backlinks' },
  { kind: 'prospect', label: 'Prospects' },
]

/** What the page says of the last action, in a polite line that stays mounted. */
type Said = { kind: 'none' } | { kind: 'said'; message: string; failed: boolean } | { kind: 'undo'; message: string; id: string }

/**
 * The inbox (DESIGN.md, Inbox; CONTEXT.md, "Inbox"): what waits on the
 * operator across every account. The header counts it, the chips and the
 * account filter it, the list shows the blockers first, then each item, and
 * the open item sits beside it (`?item=`, the first one by default). After an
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
  // "Inbox (3) · Stepradar", so a background tab says how much waits.
  usePageTitle(inbox === undefined || inbox.count === 0 ? 'Inbox' : `Inbox (${inbox.count})`)

  const accountId = accounts?.find((account) => account._id === search.account)?._id ?? null
  const ofAccount = (inbox?.items ?? []).filter(
    (item) => (accountId === null || item.account?._id === accountId) && !hidden.includes(item.id)
  )
  const visible = ofAccount.filter((item) => search.kind === undefined || item.kind === search.kind)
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
    // A container, so Activity takes its column when the page is wide enough, with the sidebar open or folded.
    <div className="@container/page flex min-h-dvh lg:h-dvh">
      <div className="flex min-w-0 flex-1 flex-col">
        <InboxHeader
          inbox={inbox}
          items={ofAccount}
          search={search}
          accounts={accounts ?? []}
          accountId={accountId}
          now={now}
          itemOpen={chosen !== undefined}
        />
        <SaidLine said={said} onUndo={undo} />
        {inbox === undefined && <InboxSkeleton />}
        {inbox !== undefined && inbox.count === 0 && (
          <div className="flex-1 px-4 py-5 sm:px-6">
            <QuietInbox lastSweep={inbox.status.lastSweep} now={now} />
          </div>
        )}
        {inbox !== undefined && inbox.count > 0 && (
          <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
            <section
              aria-label="What waits on you"
              className={cn(
                // Relative, so a visually hidden label positions inside the pane and never stretches the page under the status strip.
                'relative flex min-h-0 flex-col border-mist bg-paper lg:w-[19rem] lg:shrink-0 lg:overflow-y-auto lg:border-r xl:w-[21rem] 2xl:w-[25rem]',
                {
                  'hidden lg:flex': chosen !== undefined,
                }
              )}
            >
              <InboxList
                inbox={inbox}
                visible={visible}
                open={open === undefined ? null : { id: open.id, chosen: chosen !== undefined }}
                kind={search.kind}
                filtered={search.kind !== undefined || accountId !== null}
                now={now}
              />
            </section>
            <div
              className={cn('@container relative min-w-0 flex-1 px-4 py-5 sm:px-6 lg:overflow-y-auto lg:py-6 2xl:px-8', {
                'hidden lg:block': chosen === undefined,
              })}
            >
              {open !== undefined && (
                <div className="max-w-[52rem]">
                  <OpenItem
                    key={open.id}
                    item={open}
                    focus={arrived === open.id}
                    actions={actionsFor(open)}
                    session={inbox.status.session}
                  />
                </div>
              )}
              {/* Only blockers wait: what Stepradar is doing takes the pane beside them. */}
              {open === undefined && visible.length === 0 && !(search.kind !== undefined || accountId !== null) && (
                <QuietInbox lastSweep={inbox.status.lastSweep} now={now} />
              )}
            </div>
          </div>
        )}
      </div>
      {/* Beside the inbox where the open item keeps its width; below that, the sidebar's Agents line leads to its page. */}
      <aside
        aria-label="Activity"
        className="hidden w-[19rem] shrink-0 flex-col border-l border-mist bg-paper @min-[70rem]/page:flex @min-[80rem]/page:w-[21rem]"
      >
        <ActivityFeed layout="column" accountId={accountId} />
      </aside>
    </div>
  )
}

/** The end of the operator's day, on their computer's clock: what goes stale before it goes stale today. */
function endOfToday(now: number): number {
  const day = new Date(now)
  day.setHours(24, 0, 0, 0)
  return day.getTime()
}

/** The title with what waits in one line, the filter chips with their counts, and the account filter. */
function InboxHeader(props: {
  inbox: Inbox | undefined
  items: InboxItem[]
  search: Search
  accounts: FunctionReturnType<typeof api.private.accounts.list>
  accountId: Id<'accounts'> | null
  now: number
  /** An item the operator opened, which takes the page on a narrow screen. */
  itemOpen: boolean
}) {
  const navigate = useNavigate({ from: '/' })
  const selectId = React.useId()
  const waiting = props.inbox === undefined ? null : props.inbox.blockers.length + props.items.length
  const staleToday = props.items.filter((item) => item.staleAt !== null && item.staleAt < endOfToday(props.now)).length
  const count = (kind: Kind | undefined) => props.items.filter((item) => kind === undefined || item.kind === kind).length
  return (
    <header className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-b border-mist bg-paper px-4 pt-5 pb-3.5 sm:px-6">
      <div className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1">
        <h1 className="text-metric">Inbox</h1>
        <p className="text-ash">
          {waiting === null && 'Reading what waits…'}
          {waiting === 0 && 'Nothing waits on you'}
          {waiting !== null && waiting > 0 && `${waiting} ${waiting === 1 ? 'waits' : 'wait'} on you`}
          {staleToday > 0 && ` · ${staleToday} ${staleToday === 1 ? 'goes' : 'go'} stale today`}
        </p>
      </div>
      {/* On a narrow screen an open item takes the page, and its way back is the list, so the filters wait there. */}
      <div className={cn('flex flex-wrap items-center gap-x-3 gap-y-2', { 'hidden lg:flex': props.itemOpen })}>
        <nav aria-label="Show" className="flex flex-wrap gap-1.5">
          {CHIPS.map((chip) => {
            const current = props.search.kind === chip.kind
            // A kind with nothing in it filters to an empty list, so its chip shows only while it is the filter.
            if (chip.kind !== undefined && !current && count(chip.kind) === 0) return null
            return (
              <Link
                key={chip.label}
                to="/"
                search={(prev: Search) => ({ ...prev, kind: chip.kind, item: undefined })}
                aria-current={current ? 'true' : undefined}
                className={cn(
                  'inline-flex h-7 items-center gap-1.5 rounded-full border px-3 text-[13px] outline-none focus-visible:ring-2 focus-visible:ring-ash pointer-coarse:h-11',
                  {
                    'border-ink bg-ink font-medium text-paper': current,
                    'border-fog bg-paper text-graphite hover:border-ash hover:text-ink': !current,
                  }
                )}
              >
                {chip.label}
                <span className="tabular">{count(chip.kind)}</span>
              </Link>
            )
          })}
        </nav>
        {/* The label and its select wrap together, so a narrow header never leaves "Account" at the end of a line. */}
        <span className="inline-flex items-center gap-1.5">
          <label htmlFor={selectId} className="text-[13px] text-ash">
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
            className="h-7 max-w-56 rounded-lg border border-fog bg-paper px-2 text-[13px] text-ink outline-none focus-visible:ring-2 focus-visible:ring-ash pointer-coarse:h-11"
          >
            <option value="">All accounts</option>
            {props.accounts.map((account) => (
              <option key={account._id} value={account._id}>
                {accountInWords(account)}
              </option>
            ))}
          </select>
        </span>
      </div>
    </header>
  )
}

/** What the last action did, and Undo while a skip or a let-go waits; a polite line that stays mounted. */
function SaidLine(props: { said: Said; onUndo: (id: string) => void }) {
  const { said } = props
  return (
    <div
      aria-live="polite"
      className={cn('flex items-center gap-3 border-mist bg-paper px-4 text-sm sm:px-6', {
        'border-b py-2': said.kind !== 'none',
        'text-signal-red-deep': said.kind === 'said' && said.failed,
      })}
    >
      {said.kind !== 'none' && <p role="status">{said.message}</p>}
      {said.kind === 'undo' && (
        <Button size="sm" variant="ghost" onClick={() => props.onUndo(said.id)}>
          Undo
        </Button>
      )}
    </div>
  )
}

/** The list pane: the blockers, then what waits, or one line when nothing does. */
function InboxList(props: {
  inbox: Inbox
  visible: InboxItem[]
  open: { id: string; chosen: boolean } | null
  kind: Kind | undefined
  filtered: boolean
  now: number
}) {
  const { blockers } = props.inbox
  const { filtered } = props
  return (
    <>
      {blockers.length > 0 && (
        <ul aria-label="Only you can do these" className="flex flex-col gap-2 p-3">
          {blockers.map((blocker) => (
            <BlockerRow key={blockerKey(blocker)} blocker={blocker} />
          ))}
        </ul>
      )}
      {props.visible.length > 0 && (
        <ul className="divide-y divide-mist pb-3">
          {props.visible.map((item) => (
            <ItemRow key={item.id} item={item} open={openAs(item, props.open)} now={props.now} />
          ))}
        </ul>
      )}
      {props.visible.length === 0 && (
        <div className="p-4">
          <Empty
            action={
              filtered && (
                <Link
                  to="/"
                  search={{}}
                  className="text-sm font-medium text-graphite underline decoration-fog underline-offset-2 hover:text-ink"
                >
                  Show everything
                </Link>
              )
            }
          >
            {emptyLine(props.kind, filtered, blockers.length > 0)}
          </Empty>
        </div>
      )}
    </>
  )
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
  if (blocked) return 'Nothing else waits on you. Once the blockers above are cleared, what Stepradar finds shows here.'
  return 'Nothing waits on you. Stepradar looks for threads every hour; what it finds shows here.'
}

/** Whether a row is the open item: the one the operator opened, or the one open by default beside the list. */
function openAs(item: InboxItem, open: { id: string; chosen: boolean } | null): 'chosen' | 'default' | null {
  if (open === null || open.id !== item.id) return null
  return open.chosen ? 'chosen' : 'default'
}

function InboxSkeleton() {
  return (
    <div aria-hidden className="flex flex-1 flex-col gap-3 p-4 lg:flex-row">
      <div className="flex flex-col gap-3 lg:w-[19rem] xl:w-[21rem] 2xl:w-[25rem]">
        <Skeleton className="h-16 rounded-lg" />
        <Skeleton className="h-16 rounded-lg" />
        <Skeleton className="h-16 rounded-lg" />
      </div>
      <Skeleton className="h-80 flex-1 rounded-xl" />
    </div>
  )
}
