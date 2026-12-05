import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { accountInWords, plural } from '@stepradar/shared'
import { Link } from '@tanstack/react-router'
import { useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { Button, Skeleton } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'

/**
 * Activity (DESIGN.md, Activity; CONTEXT.md, "Activity"): what Stepradar's
 * agents do behind the scenes, beside the inbox and on its own page. What
 * runs now, what runs next and when, and what ran today, newest first: a line
 * per sweep, amber where it waits on the operator, red where it failed. A
 * line that arrives while the page is open slides in once; nothing loops.
 */

type View = FunctionReturnType<typeof api.private.activity.view>
type Line = View['lines'][number]
type NowLine = View['now'][number]
type NextLine = View['next'][number]

/** The start of the operator's day on their computer's clock: Today begins there. */
function startOfDay(now: number): number {
  const day = new Date(now)
  day.setHours(0, 0, 0, 0)
  return day.getTime()
}

/** A time in the feed's right-hand column: 24-hour, so every row's time is five characters wide. */
function clock(at: number): string {
  return new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(at))
}

/** When a next run starts: its time today, else its day ("Sat 12"), as the weekly backlink pass is days away. */
function nextTime(at: number): string {
  if (startOfDay(at) === startOfDay(Date.now())) return clock(at)
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric' }).format(new Date(at))
}

function dayName(at: number): string {
  return new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(at))
}

const ACTIVITY_CLOCK_MS = 60_000

/**
 * The feed's query at the studio's clock, a minute at a time, Today from the
 * start of the day: the sidebar and the feed read it with the same arguments,
 * so they share one subscription; the last answer stays while the next loads.
 */
export function useActivity(): { view: View | undefined; now: number } {
  const now = Math.floor(useNow(ACTIVITY_CLOCK_MS) / ACTIVITY_CLOCK_MS) * ACTIVITY_CLOCK_MS
  const view = useStableQuery(api.private.activity.view, { since: startOfDay(now), now })
  return { view, now }
}

/**
 * The feed: a header with the state in a word and the next look, then Now,
 * Next and Today. `column` is the inbox's right-hand column, with a footer
 * that leads to the page; `page` is the Activity page.
 */
export function ActivityFeed(props: { layout: 'column' | 'page'; accountId: Id<'accounts'> | null }) {
  const { view, now } = useActivity()
  const arrived = useArrivals(view?.lines)
  const headingId = React.useId()
  return (
    <section aria-labelledby={headingId} className="flex min-h-0 flex-1 flex-col">
      {/* The inbox header's paddings and title size on one line, so in the column the two heads share their rule. */}
      <header
        className={cn('flex shrink-0 items-baseline justify-between gap-x-3 gap-y-1', {
          'border-b border-mist bg-paper px-4 pt-5 pb-3.5 sm:px-5': props.layout === 'column',
          'mb-6 flex-wrap justify-start': props.layout === 'page',
        })}
      >
        <h2 id={headingId} className="text-metric">
          Activity
        </h2>
        {view !== undefined && <StateWord view={view} nextLook={props.layout === 'page'} />}
      </header>
      {/* On its page the feed is one card over the canvas, its timeline's dots ringed in the card's paper. */}
      <div
        className={cn('min-h-0 flex-1 pb-4', {
          'overflow-y-auto px-4 sm:px-5': props.layout === 'column',
          'surface card-x pt-1': props.layout === 'page',
        })}
      >
        {view === undefined ? (
          <FeedSkeleton />
        ) : (
          <>
            <Group title="Now" aside={<span className={TIME}>{clock(now)}</span>}>
              {view.now.length === 0 ? (
                <Quiet>Nothing runs this minute.</Quiet>
              ) : (
                <ol className="timeline">
                  {view.now.map((line) => (
                    <NowRow key={line.key} line={line} />
                  ))}
                </ol>
              )}
            </Group>
            <Group title="Next" aside={<ListenNow accountId={props.accountId} />}>
              {view.next.length === 0 ? (
                <Quiet>Nothing is set to run: every account is paused or answers nobody.</Quiet>
              ) : (
                <ol className="timeline">
                  {view.next.map((line) => (
                    <NextRow key={line.key} line={line} />
                  ))}
                </ol>
              )}
            </Group>
            <Group title="Today" aside={<span className={TIME}>{dayName(now)}</span>}>
              {view.lines.length === 0 ? (
                <Quiet>Nothing ran yet today.</Quiet>
              ) : (
                <ol className="timeline">
                  {view.lines.map((line) => (
                    <LineRow key={line.key} line={line} arrived={arrived.has(line.key)} />
                  ))}
                </ol>
              )}
            </Group>
          </>
        )}
      </div>
      {props.layout === 'column' && view !== undefined && (
        <footer className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-mist bg-paper-tint px-4 py-2.5 text-xs text-graphite sm:px-5">
          <Totals totals={view.totals} />
          <Link
            to="/activity"
            className="ml-auto font-medium text-graphite underline decoration-fog underline-offset-2 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-ash pointer-coarse:py-3"
          >
            All activity
          </Link>
        </footer>
      )}
      {props.layout === 'page' && view !== undefined && (
        <p className="pt-3 text-xs text-graphite">
          <Totals totals={view.totals} />
        </p>
      )}
    </section>
  )
}

/**
 * The keys of lines that arrived after the feed first showed: those slide
 * in once. The first lines the page shows were there already, so they stand.
 */
function useArrivals(lines: Line[] | undefined): ReadonlySet<string> {
  const [first, setFirst] = React.useState<ReadonlySet<string> | null>(null)
  if (lines !== undefined && first === null) setFirst(new Set(lines.map((line) => line.key)))
  if (first === null || lines === undefined) return new Set()
  return new Set(lines.filter((line) => !first.has(line.key)).map((line) => line.key))
}

const STATE_WORDS: Record<View['state'], { dot: string; word: string }> = {
  working: { dot: 'bg-field-green', word: 'Working' },
  waits: { dot: 'bg-alert-amber', word: 'Waits on you' },
  idle: { dot: 'bg-fog', word: 'Idle' },
}

/** A time or a count in a row: mono, tabular, as the inbox writes its counts. */
const TIME = 'font-mono text-[11px] tabular text-ash'

/** The state in a word, and on the page, where there is room, when it looks again for every account (Next says it in the column). */
function StateWord(props: { view: View; nextLook: boolean }) {
  const state = STATE_WORDS[props.view.state]
  const listen = props.view.next.find((line) => line.key === 'listen')
  return (
    <p className="flex items-center gap-1.5 whitespace-nowrap text-ash">
      <span aria-hidden className={cn('size-2 shrink-0 rounded-full', state.dot)} />
      {state.word}
      {props.nextLook && listen?.when.kind === 'at' && ` · next look ${clock(listen.when.at)}`}
    </p>
  )
}

function Group(props: { title: string; aside: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="pt-4">
      <div className="flex h-7 items-center justify-between gap-3">
        <h3 className="eyebrow">{props.title}</h3>
        {props.aside}
      </div>
      <div className="pt-1">{props.children}</div>
    </section>
  )
}

function Quiet(props: { children: React.ReactNode }) {
  return <p className="py-1 text-[13px] text-ash">{props.children}</p>
}

/** A row of the timeline: a dot on the rule, the words, and a time at the right edge. */
function Row(props: {
  dot: 'done' | 'now' | 'held' | 'next' | 'waits' | 'failed'
  time: React.ReactNode
  arrived?: boolean
  children: React.ReactNode
  note?: string | null
}) {
  return (
    <li className={cn('timeline-row', `timeline-${props.dot}`, { 'timeline-arrive': props.arrived === true })}>
      <span className="min-w-0">{props.children}</span>
      <span className={cn('timeline-time pt-px text-right', TIME)}>{props.time}</span>
      {props.note !== undefined && props.note !== null && <small className="col-span-2 block pt-0.5 text-xs text-ash">{props.note}</small>}
    </li>
  )
}

const NOW_DOTS: Record<NowLine['tone'], 'now' | 'held' | 'waits'> = { working: 'now', held: 'held', waits: 'waits' }

function NowRow(props: { line: NowLine }) {
  const { line } = props
  return (
    <Row dot={NOW_DOTS[line.tone]} time={line.tone === 'working' ? 'now' : clock(line.since)}>
      {line.text}
    </Row>
  )
}

function NextRow(props: { line: NextLine }) {
  const { when } = props.line
  return (
    <Row dot="next" time={when.kind === 'at' ? nextTime(when.at) : when.kind === 'due' ? 'due' : when.words}>
      {props.line.text}
    </Row>
  )
}

const LINE_DOTS: Record<Line['tone'], 'done' | 'waits' | 'failed'> = { done: 'done', kept: 'done', waits: 'waits', failed: 'failed' }

function LineRow(props: { line: Line; arrived: boolean }) {
  const { line } = props
  return (
    <Row dot={LINE_DOTS[line.tone]} time={clock(line.at)} arrived={props.arrived} note={line.note}>
      {line.parts.map((part, index) =>
        part.strong === true ? (
          <b key={index} className="font-medium text-ink">
            {part.text}
          </b>
        ) : (
          <React.Fragment key={index}>{part.text}</React.Fragment>
        )
      )}
    </Row>
  )
}

function Totals(props: { totals: View['totals'] }) {
  const { read, kept, drafts } = props.totals
  return (
    <span>
      Today: <b className="font-medium text-ink tabular">{read}</b> read · <b className="font-medium text-ink tabular">{kept}</b> kept ·{' '}
      <b className="font-medium text-ink tabular">{drafts}</b> {plural(drafts, 'draft', 'drafts')}
    </span>
  )
}

function FeedSkeleton() {
  return (
    <div aria-hidden className="flex flex-col gap-3 pt-5">
      <Skeleton className="h-3 w-16" />
      <Skeleton className="h-4 w-11/12" />
      <Skeleton className="h-4 w-3/4" />
      <Skeleton className="mt-3 h-3 w-16" />
      <Skeleton className="h-4 w-10/12" />
      <Skeleton className="h-4 w-2/3" />
    </div>
  )
}

type ListenState = { status: 'idle' } | { status: 'sending' } | { status: 'done'; message: string; failed: boolean }

/**
 * Listen now: a sweep of every account not paused, or of the one the inbox
 * is filtered to, now instead of at the next look; what each refused, in its
 * own words.
 */
function ListenNow(props: { accountId: Id<'accounts'> | null }) {
  const accounts = useQuery(api.private.accounts.list, {})
  const listenNow = useMutation(api.private.replies.listenNow)
  const [state, setState] = React.useState<ListenState>({ status: 'idle' })
  const targets = (accounts ?? []).filter((account) => (props.accountId === null ? !account.paused : account._id === props.accountId))
  const send = () => {
    setState({ status: 'sending' })
    void Promise.allSettled(targets.map((account) => listenNow({ accountId: account._id }))).then((results) => {
      const refused = results.flatMap((result, index) => {
        const account = targets[index]
        if (result.status === 'fulfilled' || account === undefined) return []
        return [`${accountInWords(account)}: ${errorMessage(result.reason)}`]
      })
      const listening = results.length - refused.length
      const started = listening === 0 ? [] : [`Looking for ${listening} ${plural(listening, 'account', 'accounts')}.`]
      setState({ status: 'done', message: [...started, ...refused].join(' '), failed: refused.length > 0 })
    })
  }
  return (
    <span className="flex min-w-0 items-center gap-2">
      <span
        aria-live="polite"
        className={cn('truncate text-xs', { 'text-signal-red-deep': state.status === 'done' && state.failed })}
        title={state.status === 'done' ? state.message : undefined}
      >
        {state.status === 'done' && state.message}
      </span>
      <Button
        size="sm"
        variant="ghost"
        className="-mr-2.5"
        busy={state.status === 'sending'}
        disabled={targets.length === 0}
        onClick={send}
      >
        Listen now
      </Button>
    </span>
  )
}
