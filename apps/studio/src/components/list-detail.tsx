import { ArrowLeftIcon } from '@phosphor-icons/react'
import { Link, type LinkProps } from '@tanstack/react-router'
import React from 'react'
import type { ItemActions } from './open-item-parts'
import { Button, Empty } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'

/**
 * A list beside the one item open in it (DESIGN.md, List and detail): the
 * inbox, Backlinks, Prospects, AI answers, an account's communities and
 * Settings. The list is
 * 22.5rem wide on a wide screen, scrolling on its own; the open item takes
 * the rest, at most 42.5rem of reading width. On a narrow screen the two
 * stack: an item the operator opened takes the page, with a way back. Each
 * item opens at its top.
 */
export function ListDetail(props: { label: string; list: React.ReactNode; detail: React.ReactNode; open: OpenRow }) {
  const chosen = props.open !== null && props.open.chosen
  return (
    <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
      <section
        aria-label={props.label}
        className={cn('flex min-h-0 flex-col border-mist p-2 lg:w-[22.5rem] lg:shrink-0 lg:overflow-y-auto lg:border-r', {
          'hidden lg:flex': chosen,
        })}
      >
        {props.list}
      </section>
      {/* Keyed by the open item: the pane scrolls on its own, and would keep the last one's place. */}
      <div
        key={props.open?.id}
        className={cn('@container min-w-0 flex-1 px-4 py-6 sm:px-10 sm:py-8 lg:overflow-y-auto', { 'hidden lg:block': !chosen })}
      >
        <div className="flex max-w-[42.5rem] flex-col gap-5">{props.detail}</div>
      </div>
    </div>
  )
}

/** The open item of a list: its id, and whether the operator opened it (in the address) or it is open by default beside the list. */
export type OpenRow = { id: string; chosen: boolean } | null

/**
 * A list row's link props: two lines, current while it is open, the open one
 * on the selection grey. The one open by default shows so only beside the
 * list, on a wide screen: on a narrow one nothing is open until the operator
 * opens it.
 */
export function listRowProps(id: string, open: OpenRow): { 'aria-current': 'true' | undefined; className: string } {
  const isOpen = open !== null && open.id === id
  return {
    'aria-current': isOpen ? 'true' : undefined,
    className: cn(
      'flex flex-col rounded-lg px-3 py-2.5 outline-none hover:bg-paper-warm focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-inset',
      { 'bg-paper-warm': isOpen && open.chosen, 'lg:bg-paper-warm': isOpen && !open.chosen }
    ),
  }
}

/** The pages that list their items with the open one in the address (`?id=`) beside the list. */
type ItemPage = '/backlinks' | '/prospects' | '/ai-answers' | '/settings'

/** One row of such a page: its title, then where it is and what was measured. */
type Row = { id: string; title: string; meta: string }

/** The rows of the open tab, each a link that opens it and keeps the tab, or one line when the tab holds none. */
export function ItemRows(props: { to: ItemPage; rows: Row[]; open: OpenRow; empty: string }) {
  if (props.rows.length === 0) {
    return (
      <div className="p-3">
        <Empty>{props.empty}</Empty>
      </div>
    )
  }
  return <RowList to={props.to} rows={props.rows} open={props.open} />
}

/** Rows under their group's name, as the inbox names its kinds; nothing while the group holds none. */
export function ItemGroup(props: { name: string; to: ItemPage; rows: Row[]; open: OpenRow }) {
  if (props.rows.length === 0) return null
  return (
    <section aria-label={props.name} className="flex flex-col gap-px pb-2">
      <h2 aria-hidden className="eyebrow px-3 pt-2 pb-1">
        {props.name}
      </h2>
      <RowList to={props.to} rows={props.rows} open={props.open} />
    </section>
  )
}

/** A page's rows, each a link that opens it. Each links from its own page, so the search it keeps is that page's and not any route's. */
export function RowList(props: { to: ItemPage; rows: Row[]; open: OpenRow }) {
  return (
    <ul className="flex flex-col gap-px">
      {props.rows.map((row) => (
        <li key={row.id}>
          <Link from={props.to} to={props.to} search={(prev) => ({ ...prev, id: row.id })} {...listRowProps(row.id, props.open)}>
            <RowLines title={row.title} meta={row.meta} />
          </Link>
        </li>
      ))}
    </ul>
  )
}

/** A row's two lines: its title, then where it is and what was measured. */
export function RowLines(props: { title: string; meta: string }) {
  return (
    <>
      <span className="truncate text-sm font-medium text-ink">{props.title}</span>
      <span className="truncate text-[13px] text-ash">{props.meta}</span>
    </>
  )
}

/** On a narrow screen the open item takes the page: the quiet way back to the list, wherever the page keeps its open item in the address. */
export function BackLink(props: LinkProps & { children: React.ReactNode }) {
  const { children, ...rest } = props
  return (
    <Link
      {...rest}
      className="inline-flex items-center gap-1.5 self-start rounded-md text-[13px] text-ash outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:min-h-11 lg:hidden"
    >
      <ArrowLeftIcon aria-hidden size={14} />
      {children}
    </Link>
  )
}

/** The way back to an item page's list, which keeps its tab. */
export function BackToList(props: { to: ItemPage; children: React.ReactNode }) {
  return (
    <BackLink from={props.to} to={props.to} search={(prev) => ({ ...prev, id: undefined })}>
      {props.children}
    </BackLink>
  )
}

/**
 * The tabs a page's bar shows, each with its count (null: a tab of settings,
 * which counts nothing). A tab with nothing in it would open an empty list,
 * so it shows only while it is the current one; the first tab always shows.
 */
export function shownTabs<T, E extends { tab: T }>(
  tabs: readonly E[],
  current: T,
  count: (entry: E) => number | null
): (E & { current: boolean; count: number | null })[] {
  return tabs.flatMap((entry, index) => {
    const shown = { ...entry, current: entry.tab === current, count: count(entry) }
    return shown.current || index === 0 || shown.count !== 0 ? [shown] : []
  })
}

/** What a page says of the last step taken on an open item, and, in the inbox, Undo while a skip or a let-go waits. */
export type Said = { kind: 'none' } | { kind: 'said'; message: string; failed: boolean } | { kind: 'undo'; message: string; id: string }

/** The last step said in a polite line under the bar, which stays mounted so the change is read out. */
export function SaidLine(props: { said: Said; onUndo?: (id: string) => void }) {
  const { said, onUndo } = props
  return (
    <div
      aria-live="polite"
      className={cn('flex shrink-0 items-center gap-3 border-mist bg-paper px-4 text-[13px] sm:px-5', {
        'border-b py-2': said.kind !== 'none',
        'text-signal-red-deep': said.kind === 'said' && said.failed,
      })}
    >
      {said.kind !== 'none' && <p role="status">{said.message}</p>}
      {said.kind === 'undo' && onUndo !== undefined && (
        <Button size="sm" variant="ghost" onClick={() => onUndo(said.id)}>
          Undo
        </Button>
      )}
    </div>
  )
}

/** Says how something ended in the line under the bar, red where it failed. */
export type Say = (message: string, outcome: 'done' | 'failed') => void

/**
 * The open item's steps on a page of its own, said in a polite line under
 * the bar, so a step that moves the item to another tab is never silent.
 * Let go goes at once here: only the inbox waits for Undo.
 */
export function usePageActions(): { actions: ItemActions; say: Say; line: React.ReactNode } {
  const [said, setSaid] = React.useState<Said>({ kind: 'none' })
  const say: Say = (message, outcome) => setSaid({ kind: 'said', message, failed: outcome === 'failed' })
  const actions: ItemActions = {
    done: (message) => say(message, 'done'),
    later: (message, send) => {
      send().then(
        () => say(message, 'done'),
        (caught: unknown) => say(errorMessage(caught), 'failed')
      )
    },
  }
  return { actions, say, line: <SaidLine said={said} /> }
}
