import { api } from '@stepradar/convex/_generated/api'
import { SITE_ANSWER_LABELS, passWords } from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { BacklinkReading, backlinkFacts } from './backlink-parts'
import { BacklinkStanding } from './backlink-standing'
import { Alert, Button, Card, Collapsible, Empty, ErrorLine, Skeleton } from './ui'
import { errorMessage } from '@/lib/errors'
import { formatDateTime, relativeTime } from '@/lib/format'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'

/**
 * The backlinks a pass kept (ADR 0014, decisions 3, 5 to 8): Find
 * backlinks and how the last pass went, then each backlink with what Google,
 * Tranco and the session's read said of it, how to reach its site, and the
 * message the writer drafts when asked, for the operator to send themselves.
 */

/** The clock steps every half minute: a pass waits on the extension, then reads for a few minutes. */
const CLOCK_MS = 30_000

type View = FunctionReturnType<typeof api.private.backlinks.list>
type Backlink = View['backlinks'][number]
type Voice = View['voices'][number]

type RowState = { status: 'idle' } | { status: 'saving'; action: string } | { status: 'error'; message: string }

export function BacklinksCard(props: { sponsorName: string }) {
  const now = useNow(CLOCK_MS)
  const view = useStableQuery(api.private.backlinks.list, { now: Math.floor(now / CLOCK_MS) * CLOCK_MS })
  if (view === undefined) return <Skeleton className="h-40" />
  const fresh = view.backlinks.filter((backlink) => backlink.status.kind === 'new')
  const contacted = view.backlinks.filter((backlink) => backlink.status.kind === 'contacted')
  const lost = view.backlinks.filter((backlink) => backlink.status.kind === 'lost')
  const live = view.backlinks.filter((backlink) => backlink.status.kind === 'live')
  const closed = view.backlinks.filter((backlink) => backlink.status.kind === 'let_go' || backlink.status.kind === 'said_no')
  return (
    <Card
      title="Backlinks"
      count={fresh.length}
      description="Pages whose readers may need your product. Round-ups of your competitors first, then the best placed on Google."
      actions={<FindButton view={view} />}
      flush
    >
      <div className="card-x flex flex-col gap-1 border-b border-mist py-3 text-xs">
        <PassLine view={view} />
        <OutreachLine outreach={view.outreach} />
      </div>
      {view.backlinks.length === 0 ? (
        <div className="card-x pb-4">
          <Empty>No backlinks yet. Find backlinks searches Google, signed out, for your backlink searches and reads what it finds.</Empty>
        </div>
      ) : (
        <>
          <BacklinkRows
            rows={[...fresh, ...contacted, ...lost, ...live]}
            voices={view.voices}
            sponsorName={props.sponsorName}
            nextMessageAt={view.nextMessageAt}
          />
          {closed.length > 0 && (
            <div className="card-x border-t border-mist py-3">
              <Collapsible summary="Let go and said no" count={closed.length}>
                <BacklinkRows rows={closed} voices={view.voices} sponsorName={props.sponsorName} nextMessageAt={view.nextMessageAt} />
              </Collapsible>
            </div>
          )}
        </>
      )}
    </Card>
  )
}

/** Find backlinks: a pass now. Not while one waits on Google or reads pages, nor before any backlink search is saved. */
function FindButton(props: { view: View }) {
  const find = useMutation(api.private.backlinks.find)
  const [state, setState] = React.useState<RowState>({ status: 'idle' })
  const run = () => {
    if (state.status === 'saving') return
    setState({ status: 'saving', action: 'find' })
    find({}).then(
      () => setState({ status: 'idle' }),
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="primary"
        busy={state.status === 'saving' || props.view.busy}
        disabled={props.view.searches === 0}
        onClick={run}
      >
        Find backlinks
      </Button>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}

/** How the last pass stands, in a line; a failed one is red until a pass reads again. */
function PassLine(props: { view: View }) {
  const { pass } = props.view
  const line = (text: string) => <p className="text-ash">{text}</p>
  switch (pass.kind) {
    case 'none':
      return line('No backlink pass yet.')
    case 'waiting':
      return line(
        pass.claimed
          ? 'The extension is searching Google in an incognito window.'
          : 'Waiting for the extension to search Google: Chrome must be open with Stepradar’s extension.'
      )
    case 'reading':
      return line(`Reading the pages Google found, since ${formatDateTime(pass.startedAt)}.`)
    case 'stopped':
      return line('The last pass stopped before it finished. Find backlinks to run another.')
    case 'read':
      return line(`${passWords(pass)} ${relativeTime(pass.at)}.`)
    case 'failed':
      return (
        <Alert tone="danger" title="The last backlink pass failed">
          {pass.error}
        </Alert>
      )
  }
}

/**
 * What became of the backlinks, in two lines of plain figures, never tiles
 * (DESIGN.md, Backlinks): how many were written to, wrote back (and what),
 * went live or were lost, and the median days from writing to live.
 */
function OutreachLine(props: { outreach: View['outreach'] }) {
  const { outreach } = props
  // Nothing to count before the first site is written to.
  if (outreach.contacted === 0) return null
  const parts = [
    `Written to ${outreach.contacted}`,
    // A listing submitted to a directory gets no answer, so the share counts the sites written to by email or form.
    outreach.answerable === 0
      ? null
      : `${outreach.answered} of ${outreach.answerable} wrote back (${Math.round((outreach.answered / outreach.answerable) * 100)}%)`,
    `${outreach.live} live`,
    outreach.lost === 0 ? null : `${outreach.lost} lost`,
    outreach.daysToLive === null ? null : `live in ${Math.round(outreach.daysToLive)} days, median`,
  ].filter((part) => part !== null)
  const answers = outreach.answers.filter(({ count }) => count > 0).map(({ kind, count }) => `${SITE_ANSWER_LABELS[kind]} ${count}`)
  return (
    <p className="text-graphite tabular-nums">
      {parts.join(' · ')}
      {answers.length > 0 && <span className="text-ash"> · {answers.join(', ')}</span>}
    </p>
  )
}

function BacklinkRows(props: { rows: Backlink[]; voices: Voice[]; sponsorName: string; nextMessageAt: number | null }) {
  return (
    <ul className="divide-y divide-mist">
      {props.rows.map((backlink) => (
        <BacklinkRow key={backlink._id} backlink={backlink} {...props} />
      ))}
    </ul>
  )
}

/** One backlink on the page: its title, linking the page, what was measured, then what was read and where it stands. */
function BacklinkRow(props: { backlink: Backlink; voices: Voice[]; sponsorName: string; nextMessageAt: number | null }) {
  const { backlink } = props
  return (
    <li className="card-x flex flex-col gap-3 py-4">
      <div className="flex flex-col gap-0.5">
        <a href={backlink.url} target="_blank" rel="noreferrer" className="text-sm font-medium text-ink hover:underline">
          {backlink.title}
          <ArrowSquareOutIcon aria-hidden size={12} className="ml-1 inline" />
        </a>
        <p className="text-xs text-ash">{backlinkFacts(backlink).join(' · ')}</p>
      </div>
      <BacklinkReading backlink={backlink} sponsorName={props.sponsorName} />
      <BacklinkStanding backlink={backlink} voices={props.voices} nextMessageAt={props.nextMessageAt} actions={null} />
    </li>
  )
}
