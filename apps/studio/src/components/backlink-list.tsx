import { api } from '@stepradar/convex/_generated/api'
import { SITE_ANSWER_LABELS, passWords } from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { BacklinkCard } from './backlink-card'
import { BacklinkReading, backlinkFacts, type Backlink, type Voice } from './backlink-parts'
import { Alert, Button, Collapsible, Count, Empty, ErrorLine, Skeleton } from './ui'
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

type RowState = { status: 'idle' } | { status: 'saving'; action: string } | { status: 'error'; message: string }

/** The status groups the backlinks are read in, each under its heading, in the order the operator works them. */
const SECTIONS = [
  { kind: 'new', title: 'To write to' },
  { kind: 'contacted', title: 'Written to' },
  { kind: 'lost', title: 'Lost' },
  { kind: 'live', title: 'Live' },
] as const

type Shared = { voices: Voice[]; sponsorName: string; nextMessageAt: number | null }

/**
 * The Backlinks page under its title: what it lists with Find backlinks,
 * the last pass and the outreach numbers, then a card per site under its
 * status, and the ones let go or said no folded at the end.
 */
export function BacklinksBoard(props: { sponsorName: string }) {
  const now = useNow(CLOCK_MS)
  const view = useStableQuery(api.private.backlinks.list, { now: Math.floor(now / CLOCK_MS) * CLOCK_MS })
  return (
    <div className="flex flex-col gap-10">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <p className="max-w-[62ch] min-w-0 flex-1 text-[13px] text-graphite">
            Pages whose readers may need your product: round-ups of your competitors first, then the best placed on Google. You write to
            each site from your own mailbox.
          </p>
          {view !== undefined && <FindButton view={view} />}
        </div>
        {view !== undefined && (
          <div className="flex flex-col gap-1 text-xs">
            <PassLine view={view} />
            <OutreachLine outreach={view.outreach} />
          </div>
        )}
      </header>
      {view === undefined ? <Skeleton className="h-40" /> : <BacklinkSections view={view} sponsorName={props.sponsorName} />}
    </div>
  )
}

/** The backlinks by status, in the order the operator works them; none yet, a line on how to find some. */
function BacklinkSections(props: { view: View; sponsorName: string }) {
  const { backlinks, voices, nextMessageAt } = props.view
  if (backlinks.length === 0)
    return <Empty>No backlinks yet. Find backlinks searches Google, signed out, for your backlink searches and reads what it finds.</Empty>
  const shared = { voices, nextMessageAt, sponsorName: props.sponsorName }
  const closed = backlinks.filter((backlink) => backlink.status.kind === 'let_go' || backlink.status.kind === 'said_no')
  return (
    <>
      {SECTIONS.map((section) => (
        <BacklinkSection
          key={section.kind}
          title={section.title}
          backlinks={backlinks.filter((backlink) => backlink.status.kind === section.kind)}
          shared={shared}
        />
      ))}
      {closed.length > 0 && (
        <Collapsible summary="Let go and said no" count={closed.length}>
          <BacklinkList backlinks={closed} shared={shared} />
        </Collapsible>
      )}
    </>
  )
}

/** One status's backlinks under its heading and count; none, no section. */
function BacklinkSection(props: { title: string; backlinks: Backlink[]; shared: Shared }) {
  const id = React.useId()
  if (props.backlinks.length === 0) return null
  return (
    <section aria-labelledby={id} className="flex flex-col gap-3">
      <h2 id={id} className="flex items-center gap-2 text-title">
        {props.title}
        <Count value={props.backlinks.length} />
      </h2>
      <BacklinkList backlinks={props.backlinks} shared={props.shared} />
    </section>
  )
}

function BacklinkList(props: { backlinks: Backlink[]; shared: Shared }) {
  const { voices, nextMessageAt, sponsorName } = props.shared
  return (
    <ul className="flex flex-col gap-3">
      {props.backlinks.map((backlink) => (
        <li key={backlink._id}>
          <BacklinkCard backlink={backlink} voices={voices} nextMessageAt={nextMessageAt} actions={null}>
            <SiteHeading backlink={backlink} />
            <BacklinkReading backlink={backlink} sponsorName={sponsorName} />
          </BacklinkCard>
        </li>
      ))}
    </ul>
  )
}

/** Which site a card is: its host first, as the operator names a site, marked when a round-up; the page as a link out; what was measured. */
function SiteHeading(props: { backlink: Backlink }) {
  const { backlink } = props
  return (
    <div className="flex flex-col gap-0.5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-title text-ink">{backlink.host}</h3>
        {backlink.roundUp && (
          <span className="rounded-full border border-mist px-2 py-px text-[11px] font-medium text-graphite">Round-up</span>
        )}
      </div>
      <a
        href={backlink.url}
        target="_blank"
        rel="noreferrer"
        className="w-fit text-[13px] text-graphite underline decoration-fog underline-offset-2 hover:text-ink hover:decoration-ink"
      >
        {backlink.title}
        <ArrowSquareOutIcon aria-hidden size={12} className="ml-1 inline" />
      </a>
      <p className="text-xs text-ash">{backlinkFacts(backlink).join(' · ')}</p>
    </div>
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
