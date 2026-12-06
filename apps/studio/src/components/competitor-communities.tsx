import { api } from '@stepradar/convex/_generated/api'
import { LISTEN_COUNTS_DAYS } from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { Button, Card, ErrorLine, Skeleton } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'

/** The list's clock moves an hour at a time: only the 30 days it counts read it. */
const LIST_STEP_MS = 3_600_000

type Community = FunctionReturnType<typeof api.private.competitors.list>[number]

type RowState =
  | { status: 'idle' }
  | { status: 'saving'; what: 'toggle' | 'read' }
  | { status: 'read' }
  | { status: 'error'; message: string }

/**
 * Competitor communities (DESIGN.md, Settings; ADR 0011): a competitor's own
 * help forum, read every four hours for people stuck with it, whom the
 * operator writes to by hand, since they cannot answer there. Each row turns
 * one on or off and says when it was last read and what it found.
 */
export function CompetitorCommunitiesCard() {
  const now = useNow(LIST_STEP_MS)
  const communities = useStableQuery(api.private.competitors.list, { now: Math.floor(now / LIST_STEP_MS) * LIST_STEP_MS })
  return (
    <Card
      title="Competitor communities"
      description="A competitor's own help forum, read every four hours for people stuck with it. You cannot answer there, so the people it finds wait in your inbox to be written to by hand."
    >
      {communities === undefined && <Skeleton className="my-4 h-24" />}
      {communities !== undefined && (
        <ul className="divide-y divide-mist">
          {communities.map((community) => (
            <CommunityRow key={community.site} community={community} />
          ))}
        </ul>
      )}
    </Card>
  )
}

function CommunityRow(props: { community: Community }) {
  const { community } = props
  const setEnabled = useMutation(api.private.competitors.setEnabled)
  const readNow = useMutation(api.private.competitors.readNow)
  const [state, setState] = React.useState<RowState>({ status: 'idle' })
  const send = (what: 'toggle' | 'read', run: () => Promise<unknown>) => {
    if (state.status === 'saving') return
    setState({ status: 'saving', what })
    run().then(
      () => setState(what === 'read' ? { status: 'read' } : { status: 'idle' }),
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  const labelId = `${community.site}-name`
  // One whose competitor left the profile can still be turned off, never on.
  const locked = community.cannotRead !== null && !community.enabled
  return (
    <li className="flex flex-col gap-2 py-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
      <div className="min-w-0">
        <p className="flex flex-wrap items-baseline gap-x-2 text-sm">
          <a
            id={labelId}
            href={community.url}
            target="_blank"
            rel="noreferrer"
            className="group inline-flex items-center gap-1 rounded-sm font-medium underline-offset-2 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
          >
            {community.name}
            <ArrowSquareOutIcon aria-hidden size={12} className="text-ash group-hover:text-ink" />
          </a>
          <span className="text-xs text-ash">for people stuck with {community.competitor}</span>
        </p>
        <PassLine community={community} />
        {state.status === 'read' && <p className="mt-1 text-xs text-graphite">Reading it now; what it finds shows in the inbox.</p>}
        {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {community.enabled && (
          <Button
            size="sm"
            variant="ghost"
            busy={state.status === 'saving' && state.what === 'read'}
            onClick={() => send('read', () => readNow({ site: community.site }))}
          >
            Read now
          </Button>
        )}
        <Toggle
          labelledBy={labelId}
          on={community.enabled}
          disabled={locked || state.status === 'saving'}
          onChange={(enabled) => send('toggle', () => setEnabled({ site: community.site, enabled }))}
        />
      </div>
    </li>
  )
}

/** What the community's passes did: off, not read yet, read with its counts over 30 days, or why the last pass failed. */
function PassLine(props: { community: Community }) {
  const { community } = props
  const { lastPass, counts } = community
  if (community.cannotRead !== null) return <p className="mt-1 text-xs text-alert-amber-deep">{community.cannotRead}</p>
  if (lastPass?.kind === 'failed' && community.enabled) {
    return (
      <p className="mt-1 text-xs text-signal-red-deep">
        The last read failed {relativeTime(lastPass.at)}: {lastPass.error}
      </p>
    )
  }
  const counted = `${counts.read} read, ${counts.kept} kept in ${LISTEN_COUNTS_DAYS} days`
  if (lastPass === null)
    return <p className="mt-1 text-xs text-ash">{community.enabled ? 'Not read yet: it is read within four hours.' : 'Off.'}</p>
  return (
    <p className="mt-1 text-xs text-ash">
      {community.enabled ? `Last read ${relativeTime(lastPass.at)}` : 'Off'} · <span className="tabular">{counted}</span>
    </p>
  )
}

/** An on/off switch named by the community it turns on. */
function Toggle(props: { labelledBy: string; on: boolean; disabled: boolean; onChange: (on: boolean) => void }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={props.on}
      aria-labelledby={props.labelledBy}
      disabled={props.disabled}
      onClick={() => props.onChange(!props.on)}
      className={cn(
        'relative inline-flex h-6 w-10 shrink-0 items-center rounded-full border transition-colors outline-none focus-visible:ring-2 focus-visible:ring-focus focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50',
        { 'border-accent bg-accent': props.on, 'border-fog bg-paper-tint': !props.on }
      )}
    >
      <span
        aria-hidden
        className={cn('inline-block size-4 rounded-full shadow-sm transition-transform', {
          'translate-x-[1.125rem] bg-paper': props.on,
          'translate-x-[0.1875rem] bg-ash': !props.on,
        })}
      />
    </button>
  )
}
