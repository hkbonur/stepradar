import { api } from '@stepradar/convex/_generated/api'
import {
  BuildingsIcon,
  ChatCircleTextIcon,
  GearSixIcon,
  LinkIcon,
  PlusIcon,
  PulseIcon,
  QuestionIcon,
  TrayIcon,
} from '@phosphor-icons/react'
import { Link, Navigate, Outlet, createRootRoute, useLocation, useMatchRoute } from '@tanstack/react-router'
import { STEPRADAR_PROTOCOL, handleOf, placeLabel, placeOf } from '@stepradar/shared'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { studioKey } from '@/lib/studio-key'
import { AccountMark, accountState } from '@/components/account-mark'
import { useActivity } from '@/components/activity-feed'
import { Health } from '@/components/health'
import { Alert, Mono, Skeleton } from '@/components/ui'
import { cn } from '@/lib/cn'
import { browserTimezone } from '@/lib/format'
import { useInbox, type Inbox } from '@/lib/use-inbox'
import { useNow } from '@/lib/use-now'

// `exact`: an account's page lights up the account's row instead, so the section stays dark there and the sidebar never
// shows two selections at once.
const INBOX = { to: '/', label: 'Inbox', icon: TrayIcon, exact: true } as const
const ACTIVITY = { to: '/activity', label: 'Activity', icon: PulseIcon, exact: false } as const
const BACKLINKS = { to: '/backlinks', label: 'Backlinks', icon: LinkIcon, exact: false } as const
const PROSPECTS = { to: '/prospects', label: 'Prospects', icon: BuildingsIcon, exact: false } as const
const AI_ANSWERS = { to: '/ai-answers', label: 'AI answers', icon: ChatCircleTextIcon, exact: false } as const
const SETTINGS = { to: '/settings', label: 'Settings', icon: GearSixIcon, exact: false } as const
const HELP = { to: '/help', label: 'Help', icon: QuestionIcon, exact: false } as const

type AccountRow = FunctionReturnType<typeof api.private.accounts.list>[number]

/** The one mark a roster row may carry: what waits on the operator, else nothing. */
type WaitingMark = { kind: 'waiting'; count: number } | { kind: 'none' }

/** Below this width the sidebar is a rail that opens over the page, so the page keeps its width on a phone. */
const NARROW_QUERY = '(max-width: 767px)'

function subscribeNarrow(onChange: () => void): () => void {
  const query = window.matchMedia(NARROW_QUERY)
  query.addEventListener('change', onChange)
  return () => query.removeEventListener('change', onChange)
}

function useNarrow(): boolean {
  return React.useSyncExternalStore(
    subscribeNarrow,
    () => window.matchMedia(NARROW_QUERY).matches,
    () => false
  )
}

function Sidebar(props: {
  collapsed: boolean
  onToggle: () => void
  /** On a narrow screen, the open sidebar lies over the page instead of beside it, and a link followed or Escape closes it. */
  overlay?: { onClose: () => void }
}) {
  const inbox = useInbox()
  const activity = useActivity()
  const now = useNow(60_000)
  const workspace = useQuery(api.private.workspace.get, {})
  const name = workspace?.sponsorName ?? 'Stepradar'
  return (
    // Sticky rather than a scroll container of its own: the page keeps window scroll, which the router resets on navigation.
    <aside
      className={cn(
        'top-0 flex h-dvh shrink-0 flex-col self-start border-r border-mist bg-paper-tint transition-[width] duration-200 ease-out-quint',
        {
          'w-[220px]': !props.collapsed,
          'w-14': props.collapsed,
          sticky: props.overlay === undefined,
          'fixed left-0 z-30 shadow-xl': props.overlay !== undefined,
        }
      )}
      onClickCapture={(event) => {
        if (props.overlay && event.target instanceof Element && event.target.closest('a')) props.overlay.onClose()
      }}
      onKeyDown={(event) => {
        if (props.overlay && event.key === 'Escape') props.overlay.onClose()
      }}
    >
      {/* The workspace: the product's initial on the accent and its name; the initial folds and opens the sidebar. */}
      <div className="flex h-12 shrink-0 items-center gap-2 px-2.5">
        <button
          type="button"
          onClick={props.onToggle}
          className={cn(
            'flex h-8 min-w-0 items-center gap-2 rounded-md px-1.5 hover:bg-hairline-strong focus-visible:ring-2 focus-visible:ring-focus focus-visible:outline-none',
            { 'mx-auto': props.collapsed }
          )}
          aria-label={props.collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={props.collapsed ? name : undefined}
        >
          <span
            aria-hidden
            className="flex size-5 shrink-0 items-center justify-center rounded-[5px] bg-accent text-[11px] font-semibold text-paper"
          >
            {name.slice(0, 1).toUpperCase()}
          </span>
          {!props.collapsed && <span className="truncate text-sm font-semibold tracking-[-0.005em] text-ink">{name}</span>}
        </button>
      </div>
      <nav aria-label="Inbox, activity, backlinks, prospects and AI answers" className="flex shrink-0 flex-col gap-px px-2">
        <NavItem item={INBOX} count={inbox?.count ?? 0} collapsed={props.collapsed} />
        <NavItem item={ACTIVITY} count={0} collapsed={props.collapsed} />
        <NavItem item={BACKLINKS} count={waitingOf(inbox, 'backlink')} collapsed={props.collapsed} />
        <NavItem item={PROSPECTS} count={waitingOf(inbox, 'prospect')} collapsed={props.collapsed} />
        <NavItem item={AI_ANSWERS} count={0} collapsed={props.collapsed} />
      </nav>
      <AccountRoster collapsed={props.collapsed} inbox={inbox} />
      {/* How Stepradar stands, in one line, then Help and Settings. */}
      <div className="flex shrink-0 flex-col gap-px px-2 pt-2 pb-3">
        {inbox !== undefined && (
          <Health status={inbox.status} agents={activity.view?.state ?? 'idle'} now={now} collapsed={props.collapsed} />
        )}
        <nav aria-label="Help and settings" className="flex flex-col gap-px">
          <NavItem item={HELP} count={0} collapsed={props.collapsed} />
          <NavItem item={SETTINGS} count={0} collapsed={props.collapsed} />
        </nav>
      </div>
    </aside>
  )
}

/** How many backlinks or prospects wait on the operator in the inbox, for their entry's count. */
function waitingOf(inbox: Inbox | undefined, kind: 'backlink' | 'prospect'): number {
  return inbox?.items.filter((item) => item.kind === kind).length ?? 0
}

/** A nav entry: icon and name when open, the icon alone on the rail, where a count of what waits shrinks to a dot. */
function NavItem(props: {
  item: typeof INBOX | typeof ACTIVITY | typeof BACKLINKS | typeof PROSPECTS | typeof AI_ANSWERS | typeof SETTINGS | typeof HELP
  count: number
  collapsed: boolean
}) {
  const ItemIcon = props.item.icon
  const name = props.count > 0 ? `${props.item.label}, ${props.count} waiting` : props.item.label
  return (
    <Link
      to={props.item.to}
      activeOptions={{ exact: props.item.exact, includeSearch: false }}
      className={cn(
        'flex h-[30px] items-center gap-2 rounded-md px-2 text-[13px] font-medium text-graphite hover:bg-paper-warm focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset focus-visible:outline-none',
        {
          'justify-center px-0': props.collapsed,
        }
      )}
      activeProps={{ className: 'bg-hairline-strong text-ink' }}
      title={props.collapsed ? name : undefined}
      aria-label={props.collapsed ? name : undefined}
    >
      {(state) => (
        <>
          <span className="relative flex shrink-0">
            <ItemIcon size={16} className={state.isActive ? 'text-ink' : 'text-ash'} aria-hidden />
            {props.collapsed && props.count > 0 && (
              <span aria-hidden className="absolute -top-0.5 -right-0.5 size-1.5 rounded-full bg-accent ring-2 ring-paper-tint" />
            )}
          </span>
          {!props.collapsed && <span className="truncate">{props.item.label}</span>}
          {!props.collapsed && props.count > 0 && <span className="tabular ml-auto text-xs font-normal text-ash">{props.count}</span>}
        </>
      )}
    </Link>
  )
}

/** Every account as a row, oldest first, so the one the operator talks to is one click from any page; then Add account. */
function AccountRoster(props: { collapsed: boolean; inbox: Inbox | undefined }) {
  const accounts = useQuery(api.private.accounts.list, {})
  const selectedAccountId = useSelectedAccountId()
  const headingId = React.useId()
  return (
    <section aria-labelledby={headingId} className="mt-4 flex min-h-0 flex-1 flex-col">
      {props.collapsed && <div aria-hidden className="mx-auto mb-2 h-px w-6 shrink-0 bg-mist" />}
      <div
        className={cn('flex h-6 shrink-0 items-center justify-between pr-2 pl-4', {
          'justify-center px-0': props.collapsed,
        })}
      >
        <h2 id={headingId} className={cn('eyebrow', { 'sr-only': props.collapsed })}>
          Accounts
        </h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">
        <RosterBody accounts={accounts} inbox={props.inbox} selectedAccountId={selectedAccountId} collapsed={props.collapsed} />
        {accounts !== undefined && accounts.length > 0 && (
          <Link
            to="/setup"
            // One more account through the setup's account steps.
            search={{ add: true }}
            aria-label={props.collapsed ? 'Add account' : undefined}
            title={props.collapsed ? 'Add account' : undefined}
            className={cn(
              'flex items-center rounded-md text-[13px] text-ash hover:bg-paper-warm hover:text-ink focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset focus-visible:outline-none',
              {
                'h-[30px] gap-2 px-2': !props.collapsed,
                'mx-auto size-8 justify-center': props.collapsed,
              }
            )}
          >
            <span aria-hidden className="flex size-4 shrink-0 items-center justify-center">
              <PlusIcon size={14} />
            </span>
            {!props.collapsed && 'Add account'}
          </Link>
        )}
      </div>
    </section>
  )
}

function RosterBody(props: {
  accounts: AccountRow[] | undefined
  inbox: Inbox | undefined
  selectedAccountId: string | null
  collapsed: boolean
}) {
  if (props.accounts === undefined) return <RosterSkeleton collapsed={props.collapsed} />
  if (props.accounts.length === 0) {
    // The rail has no room for the sentence; its + button already leads to the flow.
    if (props.collapsed) return null
    return (
      <Link
        to="/setup"
        className="block rounded-md px-2 py-1.5 text-ash hover:bg-paper-warm hover:text-ink focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset focus-visible:outline-none"
      >
        No account yet.
      </Link>
    )
  }
  return (
    <ul className={cn('flex flex-col gap-px', { 'items-center': props.collapsed })}>
      {props.accounts.map((account) => (
        <li key={account._id} className={cn({ 'w-full': !props.collapsed })}>
          <AccountLink
            account={account}
            waiting={props.inbox?.items.filter((item) => item.account?._id === account._id).length ?? 0}
            selected={account._id === props.selectedAccountId}
            collapsed={props.collapsed}
          />
        </li>
      ))}
    </ul>
  )
}

function AccountLink(props: { account: AccountRow; waiting: number; selected: boolean; collapsed: boolean }) {
  const mark: WaitingMark = props.waiting > 0 ? { kind: 'waiting', count: props.waiting } : { kind: 'none' }
  const summary = rowSummary(props.account, mark)
  return (
    <Link
      to="/accounts/$accountId"
      params={{ accountId: props.account._id }}
      title={summary}
      aria-label={summary}
      aria-current={props.selected ? 'true' : undefined}
      className={cn(
        'flex items-center rounded-md text-[13px] hover:bg-paper-warm focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset focus-visible:outline-none',
        {
          'h-[30px] gap-2 px-2': !props.collapsed,
          'size-8 justify-center': props.collapsed,
          'bg-hairline-strong': props.selected,
        }
      )}
    >
      <span className="relative flex shrink-0">
        <AccountMark
          platform={props.account.platform}
          size={props.collapsed ? 24 : 16}
          state={accountState(props.account)}
          bare={!props.collapsed}
        />
        {props.collapsed && <CornerDot mark={mark} />}
      </span>
      {!props.collapsed && (
        <span
          className={cn('min-w-0 flex-1 truncate', {
            'text-ash': props.account.paused,
            'text-ink': props.selected && !props.account.paused,
            'text-graphite': !props.selected && !props.account.paused,
          })}
        >
          {handleOf(props.account)}
        </span>
      )}
      {/* One handle can sit on several forums, so a forum row names its forum where no count stands. */}
      {!props.collapsed && mark.kind === 'none' && props.account.forum !== undefined && (
        <span className="max-w-[45%] shrink-0 truncate text-xs text-ash">{props.account.forum.name}</span>
      )}
      {!props.collapsed && <RowMark mark={mark} />}
    </Link>
  )
}

function RowMark(props: { mark: WaitingMark }) {
  if (props.mark.kind === 'none') return null
  return (
    <span aria-hidden className="tabular shrink-0 text-xs text-ash">
      {props.mark.count}
    </span>
  )
}

/** The rail's version of the mark: a dot on the account mark's top-right corner, ringed so it reads against the mark. */
function CornerDot(props: { mark: WaitingMark }) {
  if (props.mark.kind === 'none') return null
  return <span aria-hidden className="absolute -top-px -right-px size-2 rounded-full bg-accent ring-2 ring-paper-tint" />
}

function RosterSkeleton(props: { collapsed: boolean }) {
  return (
    <ul aria-hidden className={cn('flex flex-col gap-px', { 'items-center': props.collapsed })}>
      {['w-24', 'w-20', 'w-28'].map((width) => (
        <li
          key={width}
          className={cn('flex items-center gap-2', { 'h-[30px] px-2': !props.collapsed, 'size-8 justify-center': props.collapsed })}
        >
          <span className="size-4 shrink-0 rounded-full bg-fog" />
          {!props.collapsed && <Skeleton className={cn('h-3', width)} />}
        </li>
      ))}
    </ul>
  )
}

/**
 * The row's tooltip and accessible name. It replaces the row's content for
 * screen readers, so "paused" is always there, never only in the fog account
 * mark. Then the mark, which is what the operator acts on; "working" only
 * when there is no mark and the account mark shows its working dot.
 */
function rowSummary(account: AccountRow, mark: WaitingMark): string {
  const parts = [`${handleOf(account)} on ${placeLabel(placeOf(account))}`]
  if (account.paused) parts.push('paused')
  if (mark.kind === 'waiting') parts.push(`${mark.count} waiting on you`)
  if (mark.kind === 'none' && accountState(account) === 'working') parts.push('working')
  return parts.join(', ')
}

/** The account the current page belongs to: its own page. */
function useSelectedAccountId(): string | null {
  const matchRoute = useMatchRoute()
  const accountPage = matchRoute({ to: '/accounts/$accountId' })
  return accountPage ? accountPage.accountId : null
}

function RootComponent() {
  useStudioKeyClaim()
  const [collapsed, setCollapsed] = React.useState(() => {
    try {
      return localStorage.getItem('sidebar') === 'collapsed'
    } catch {
      return false
    }
  })
  const toggle = () => {
    setCollapsed((current) => {
      try {
        localStorage.setItem('sidebar', current ? 'open' : 'collapsed')
      } catch {
        // Private mode: the preference lives for this tab only.
      }
      return !current
    })
  }
  const narrow = useNarrow()
  const [drawer, setDrawer] = React.useState(false)
  const workspace = useQuery(api.private.workspace.get, {})
  const accounts = useQuery(api.private.accounts.list, {})
  useFollowTimezone(workspace?.timezone)
  const location = useLocation()
  const onSetup = location.pathname === '/setup'
  // On a narrow screen the rail stays in the page's flow and the open sidebar lies over it; the wide preference is untouched.
  const open = narrow && drawer
  // Every page reads the product and the accounts, so nothing renders until they are known, and the first run goes to the
  // setup until it has both.
  if (workspace === undefined || accounts === undefined) return <div className="min-h-dvh bg-paper" />
  if ((workspace === null || accounts.length === 0) && !onSetup) return <Navigate to="/setup" replace />
  if (onSetup) return <SetupLayout />
  return (
    <div className="flex min-h-dvh bg-paper">
      {/* The first stop for the keyboard, shown only once focused: past the sidebar's nav and roster, straight to the page. */}
      <a
        href="#page"
        className="sr-only z-30 rounded-lg bg-ink px-3 py-2 text-sm font-medium text-paper focus:not-sr-only focus:fixed focus:top-3 focus:left-3"
      >
        Skip to the page
      </a>
      {narrow ? (
        <div className="w-14 shrink-0">
          <Sidebar
            collapsed={!drawer}
            onToggle={() => setDrawer((current) => !current)}
            overlay={open ? { onClose: () => setDrawer(false) } : undefined}
          />
        </div>
      ) : (
        <Sidebar collapsed={collapsed} onToggle={toggle} />
      )}
      {open && (
        <button type="button" aria-label="Close the menu" className="fixed inset-0 z-20 bg-ink/20" onClick={() => setDrawer(false)} />
      )}
      <main id="page" tabIndex={-1} className="min-w-0 flex-1 outline-none">
        <ProtocolAlert className="m-4" />
        <Outlet />
      </main>
    </div>
  )
}

/** The setup alone, no sidebar: the first run's pages need the product and an account, and Add account goes back to the inbox. */
function SetupLayout() {
  return (
    <div className="min-h-dvh bg-paper">
      <main className="mx-auto max-w-[65rem] px-4 py-8 sm:px-6 md:py-12">
        <ProtocolAlert className="mb-6" />
        <Outlet />
      </main>
    </div>
  )
}

function NotFound() {
  return (
    <div className="py-20 text-center text-ash">
      <p>There is nothing at this address.</p>
      <Link to="/" className="mt-2 inline-block underline">
        Back to the inbox
      </Link>
    </div>
  )
}

/** Says so when the backend speaks another protocol than this studio (shared `STEPRADAR_PROTOCOL`): one of them is older. */
function ProtocolAlert(props: { className: string }) {
  const protocol = useQuery(api.private.workspace.protocol, {})
  if (protocol === undefined || protocol === STEPRADAR_PROTOCOL) return null
  return (
    <Alert tone="danger" title="The studio and the backend are different versions" className={props.className}>
      The backend speaks protocol {protocol} and this studio {STEPRADAR_PROTOCOL}. Run <Mono>pnpm stepradar</Mono> again so both are the
      same.
    </Alert>
  )
}

/**
 * Keeps the workspace's timezone the one of the operator's computer, with
 * nothing to edit: when the browser reports another, the workspace takes it,
 * and the reply budget counts from its midnight.
 */
function useFollowTimezone(timezone: string | undefined): void {
  const setTimezone = useMutation(api.private.workspace.setTimezone)
  React.useEffect(() => {
    if (timezone === undefined || timezone === browserTimezone()) return
    void setTimezone({ timezone: browserTimezone() })
  }, [timezone, setTimezone])
}

/** Claims the studio key as the studio opens, so no other page can claim it first (lib/studio-key.ts). */
function useStudioKeyClaim(): void {
  const claim = useMutation(api.private.posting.claimStudioKey)
  React.useEffect(() => {
    void studioKey(claim)
  }, [claim])
}

export const Route = createRootRoute({ component: RootComponent, notFoundComponent: NotFound })
