import { api } from '@stepradar/convex/_generated/api'
import { DAY_MS, PLATFORM_KIND_LABELS, communityLabel, handleOf, plural } from '@stepradar/shared'
import { Link } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import { Pointers } from './pointers'
import { Card, Skeleton } from './ui'
import { formatDate, relativeTime } from '@/lib/format'
import type { Inbox } from '@/lib/use-inbox'

type Summary = FunctionReturnType<typeof api.private.listening.summary>
type PlaceCount = Summary['found'][number]

/**
 * The inbox when nothing waits (DESIGN.md, Inbox): what Stepradar is doing
 * instead of one line, so an operator new to it knows it works and what to
 * expect. When it last looked, what it read and kept in the last 30 days,
 * where it found someone, and where it read often and found nobody, with
 * that account's page. Only what the counts show; it proposes no new place.
 * Above it, where the operator's own results point (`Pointers`).
 */
export function QuietInbox(props: { lastSweep: Inbox['status']['lastSweep']; now: number }) {
  // The counts move by the day, so the query's argument does too: a clock that ticks every minute would run it again each time.
  const summary = useQuery(api.private.listening.summary, { now: props.now - (props.now % DAY_MS) })
  const workspace = useQuery(api.private.workspace.get, {})
  if (summary === undefined || workspace === undefined) return <Skeleton className="h-48 max-w-xl rounded-xl" />
  // The root sends every page to the setup until the product exists, so the inbox never shows without one.
  if (workspace === null) return null
  const sponsor = workspace.sponsorName
  const several = summary.accounts > 1
  return (
    <div className="flex max-w-xl flex-col gap-8">
      <Pointers now={props.now} as="card" />
      <Card title="What Stepradar is doing">
        <div className="space-y-3 text-graphite">
          <p>{lookLine(summary.accounts, props.lastSweep, props.now)}</p>
          {summary.counted.kind !== 'none' && <p>{countLine(summary, summary.counted, sponsor)}</p>}
          {summary.found.length > 0 && (
            <p>
              It found someone in <Places places={summary.found} several={several} detail={(count) => `${count.kept} found`} />.
            </p>
          )}
          {summary.quiet.length > 0 && (
            <p>
              Read often, nobody found yet: <Places places={summary.quiet} several={several} detail={(count) => `${count.read} read`} />. If
              that stays so, change where it listens or what it searches for on the account’s page.
            </p>
          )}
          <p className="text-ash">
            When a thread has someone who may need {sponsor}, it waits here with a reply Claude wrote and a judge read. Some days bring a
            few, some none.
          </p>
        </div>
        <Link
          to="/help"
          className="mt-4 inline-block text-sm font-medium text-graphite underline decoration-fog underline-offset-2 outline-none hover:text-ink focus-visible:ring-2 focus-visible:ring-focus pointer-coarse:py-3"
        >
          How Stepradar works
        </Link>
      </Card>
    </div>
  )
}

/** When it looks, and when it last did; or that every account is paused. */
function lookLine(accounts: number, lastSweep: Inbox['status']['lastSweep'], now: number): string {
  if (accounts === 0) return 'Every account is paused, so Stepradar looks nowhere. Resume one on its page.'
  const every = `Stepradar looks for threads every hour for your ${accounts} ${plural(accounts, 'account', 'accounts')}`
  if (lastSweep === null) return `${every}. It has not looked yet: Listen now, in Activity, starts the first look.`
  return `${every}. It last looked ${relativeTime(lastSweep.at, now)}, for ${handleOf(lastSweep.account)}.`
}

/** What it read and kept since the first day counted, or over the whole window, in the sponsor's name. */
function countLine(summary: Summary, counted: Exclude<Summary['counted'], { kind: 'none' }>, sponsor: string): string {
  const when = counted.kind === 'since' ? `Since ${formatDate(counted.day)}` : `In the last ${counted.days} days`
  const read = `${when} it has read ${summary.read} ${plural(summary.read, 'thread', 'threads')}`
  if (summary.kept === 0) return `${read}; none had someone who may need ${sponsor} yet.`
  return `${read} and found ${summary.kept} with someone who may need ${sponsor}.`
}

/** Places in a sentence, each linking to its tab of its account's page (a community opens there), with the account named when there are several. */
function Places(props: { places: PlaceCount[]; several: boolean; detail: (count: PlaceCount['count']) => string }) {
  return props.places.map((entry, index) => (
    <span key={`${entry.account._id}-${placeKey(entry)}`}>
      {index > 0 && (index === props.places.length - 1 ? ' and ' : ', ')}
      <Link
        to="/accounts/$accountId"
        params={{ accountId: entry.account._id }}
        search={entry.place.kind === 'community' ? { tab: 'communities', community: entry.place.name } : { tab: 'searches' }}
        className="font-medium text-ink underline decoration-fog underline-offset-2 outline-none hover:decoration-ash focus-visible:ring-2 focus-visible:ring-focus"
      >
        {placeWords(entry)}
      </Link>
      {props.several && ` for ${handleOf(entry.account)}`} ({props.detail(entry.count)})
    </span>
  ))
}

function placeKey(entry: PlaceCount): string {
  return entry.place.kind === 'community' ? `c-${entry.place.name}` : `s-${entry.place.query}`
}

/** A community as its platform writes it; a search by its words. */
function placeWords(entry: PlaceCount): string {
  if (entry.place.kind === 'community') return communityLabel(entry.account.platform, entry.place.name)
  return `${PLATFORM_KIND_LABELS[entry.account.platform]}’s search for ${entry.place.query}`
}
