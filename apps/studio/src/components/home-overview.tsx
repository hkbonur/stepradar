import { AccountName } from '@/components/account-mark'
import { api } from '@stepradar/convex/_generated/api'
import { ACCOUNT_REACH_LABELS } from '@stepradar/shared'
import { Link } from '@tanstack/react-router'
import { useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { AccountMark } from './account-mark'
import { Card, Skeleton } from './ui'
import { formatCount, relativeTime } from '@/lib/format'

type Overview = FunctionReturnType<typeof api.private.home.overview>

const ROW_LINK = 'underline decoration-fog underline-offset-2 hover:decoration-ink'

/**
 * Today's rail: how each account moved over the last week, what each reached
 * over the report's window, and the accounts' journals this week, each its
 * own card; what waits on the operator is Today itself. While no account has
 * a number read, the two number cards are one line, and an account with
 * nothing read is named once under the rows that have numbers.
 */
export function HomeOverview() {
  const overview = useQuery(api.private.home.overview, {})
  if (overview === undefined) return <Skeleton className="h-64 rounded-xl" />
  const nothingRead =
    overview.growth.accounts.every((row) => !growthRead(row)) && overview.reached.accounts.every((row) => row.reach === null)
  return (
    <>
      {nothingRead ? (
        <Card title={`Reached, last ${overview.reached.days} days`} actions={<ReportsLink />}>
          <p className="text-sm text-ash">
            {overview.reached.accounts.length === 0 ? 'No account yet.' : 'Nothing read yet for any account.'}
          </p>
        </Card>
      ) : (
        <>
          <Growth growth={overview.growth} />
          <Reached reached={overview.reached} />
        </>
      )}
      <Changes changes={overview.changes} />
    </>
  )
}

function ReportsLink() {
  return (
    <Link to="/reports" className={`text-xs text-ash ${ROW_LINK}`}>
      Reports
    </Link>
  )
}

/** Whether a growth row has a number to show: its platform counts clicks or reach, and both weeks were read. */
function growthRead(row: Overview['growth']['accounts'][number]): boolean {
  return row.clicks !== null || row.gained !== null
}

/** The accounts with nothing read, named once in one ash line instead of a "not read" row each. */
function NotReadLine(props: { accounts: Overview['reached']['accounts'][number]['account'][] }) {
  if (props.accounts.length === 0) return null
  return (
    <li className="text-xs text-ash">
      Nothing read yet for{' '}
      {props.accounts.map((account, index) => (
        <React.Fragment key={account._id}>
          {index > 0 && (index === props.accounts.length - 1 ? ' and ' : ', ')}
          <AccountName account={account} />
        </React.Fragment>
      ))}
      .
    </li>
  )
}

function Changes(props: { changes: Overview['changes'] }) {
  const { changes } = props
  return (
    <Card title="Journal" description="This week's changes to the accounts' strategy, by the analyst and the researcher.">
      {changes.count === 0 && <p className="text-sm text-ash">Nothing yet. Each account reviews its strategy on Mondays.</p>}
      <ul className="space-y-3 text-sm empty:hidden">
        {changes.entries.map((entry) => (
          <li key={entry._id} className="min-w-0">
            <Link to="/accounts/$accountId/strategy" params={{ accountId: entry.account._id }} className="line-clamp-2 hover:underline">
              <AccountName account={entry.account} className="font-medium" />: {entry.text}
            </Link>
            <span className="block text-xs text-ash">
              {relativeTime(entry.createdAt)} · by the {entry.actor}
            </span>
          </li>
        ))}
        {changes.count > changes.entries.length && (
          <li className="text-xs text-ash">and {changes.count - changes.entries.length} more in the accounts' journals</li>
        )}
      </ul>
    </Card>
  )
}

/** A count and how it moved against the week before: "12 (+4)", "3 (−1)", or the count alone when it held or nothing before was read. */
function Moved(props: { now: number; before: number | null; unit: string; signed?: boolean }) {
  const change = props.before === null ? 0 : props.now - props.before
  const sign = props.signed === true && props.now > 0 ? '+' : ''
  return (
    <span className={props.now === 0 ? 'text-ash' : undefined}>
      {sign}
      {props.now} {props.unit}
      {change !== 0 && (
        <span className={change > 0 ? 'ml-1 text-xs text-field-green-deep' : 'ml-1 text-xs text-signal-red-deep'}>
          ({change > 0 ? '+' : '−'}
          {Math.abs(change)})
        </span>
      )}
    </span>
  )
}

/** Each account's clicks and karma or followers gained in the last week against the week before. */
function Growth(props: { growth: Overview['growth'] }) {
  const { growth } = props
  return (
    <Card
      title={`Last ${growth.days} days`}
      description={`Clicks and karma or followers gained, against the ${growth.days} days before.${growth.mock ? ' Mock numbers.' : ''}`}
    >
      {growth.accounts.length === 0 && <p className="text-sm text-ash">No account yet.</p>}
      <ul className="space-y-3 text-sm empty:hidden">
        {growth.accounts.filter(growthRead).map((row) => (
          <li key={row.account._id} className="min-w-0">
            <Link to="/reports/$accountId" params={{ accountId: row.account._id }} className="font-medium hover:underline">
              <AccountName account={row.account} />
            </Link>
            <p className="tabular flex flex-wrap items-center gap-x-3">
              {/* A number the platform does not count, or not read twice in the span, is left out rather than shown as zero. */}
              {row.clicks !== null && <Moved now={row.clicks} before={row.before.clicks} unit="clicks" />}
              {row.gained !== null && (
                <Moved now={row.gained} before={row.before.gained} unit={ACCOUNT_REACH_LABELS[row.account.platform].toLowerCase()} signed />
              )}
            </p>
          </li>
        ))}
        <NotReadLine accounts={growth.accounts.filter((row) => !growthRead(row)).map((row) => row.account)} />
      </ul>
    </Card>
  )
}

/** Each account's reach over the report's window as its platform counts it, and its clicks where they are counted. */
function Reached(props: { reached: Overview['reached'] }) {
  const { reached } = props
  return (
    <Card title={`Reached, last ${reached.days} days`} actions={<ReportsLink />}>
      {reached.accounts.length === 0 && <p className="text-sm text-ash">No account yet.</p>}
      <ul className="space-y-2 text-sm empty:hidden">
        {reached.accounts
          .filter((row) => row.reach !== null)
          .map((row) => (
            <li key={row.account._id} className="tabular grid grid-cols-[auto_1fr_auto] items-center gap-2">
              <AccountMark platform={row.account.platform} size={20} state="idle" />
              <Link to="/reports/$accountId" params={{ accountId: row.account._id }} className="truncate hover:underline">
                <AccountName account={row.account} />
              </Link>
              <span>
                {row.reach === null ? null : `${formatCount(row.reach)} ${row.reachLabel.toLowerCase()}`}
                {row.clicks !== null && <span className="ml-2 text-xs text-ash">{formatCount(row.clicks)} clicks</span>}
              </span>
            </li>
          ))}
        <NotReadLine accounts={reached.accounts.filter((row) => row.reach === null).map((row) => row.account)} />
      </ul>
      {reached.mock && <p className="mt-2 text-xs text-ash">Mock numbers.</p>}
    </Card>
  )
}
