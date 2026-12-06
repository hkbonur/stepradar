import { api } from '@stepradar/convex/_generated/api'
import { SITE_ANSWER_LABELS, googlePlaceWords, passWords } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { BacklinkCard } from './backlink-card'
import { BacklinkReading, type Backlink } from './backlink-parts'
import { MetaLine, OpenTitle, type ItemActions } from './open-item-parts'
import { SearchPassLine } from './search-pass-line'
import { Button, ErrorLine } from './ui'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'

/**
 * The backlinks a pass kept (ADR 0014, decisions 3, 5 to 8), as the Backlinks
 * page and the inbox show them: a row each in the list, and the open one with
 * what was read of its page, how to reach its site, and the message the
 * writer drafts when asked, for the operator to send themselves; Find
 * backlinks, how the last pass went and what came of the outreach.
 */

export type BacklinksView = FunctionReturnType<typeof api.private.backlinks.list>

type FindState = { status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }

/** A backlink's row under its title: its site, Google's place, and whether it is a round-up of competitors. */
export function backlinkRowMeta(backlink: Backlink): string {
  return [backlink.host, googlePlaceWords(backlink.google), backlink.roundUp ? 'round-up' : null]
    .filter((part) => part !== null)
    .join(' · ')
}

/**
 * One backlink open: where it was found, its page's title as the heading,
 * who reads it, its box with the message and what to do. Its steps are said
 * through `actions`: in the inbox Let go waits for Undo and a step taken
 * opens the next item.
 */
export function BacklinkDetail(props: {
  backlink: Backlink
  sponsorName: string
  nextMessageAt: number | null
  titleId: string
  actions: ItemActions
}) {
  const { backlink } = props
  return (
    <>
      <div className="flex flex-col gap-1.5">
        <MetaLine
          parts={[backlink.roundUp ? 'Round-up' : null, `found ${relativeTime(backlink.foundAt)}`]}
          href={backlink.url}
          site={backlink.host}
        />
        <OpenTitle id={props.titleId}>{backlink.title}</OpenTitle>
      </div>
      <BacklinkCard backlink={backlink} nextMessageAt={props.nextMessageAt} actions={props.actions}>
        <BacklinkReading backlink={backlink} sponsorName={props.sponsorName} />
      </BacklinkCard>
    </>
  )
}

/** How the last pass went and what came of the outreach, in ash under the list. */
export function BacklinkPassLines(props: { view: BacklinksView }) {
  return (
    <div className="flex flex-col gap-1 px-3 pt-4 pb-2 text-xs">
      <SearchPassLine
        pass={props.view.pass}
        name="backlink"
        again="Find backlinks"
        read={(pass) => `${passWords(pass)} ${relativeTime(pass.at)}.`}
      />
      <OutreachLine outreach={props.view.outreach} />
    </div>
  )
}

/** Find backlinks: a pass now. Not while one waits on Google or reads pages, nor before any backlink search is saved. */
export function FindButton(props: { view: BacklinksView }) {
  const find = useMutation(api.private.backlinks.find)
  const [state, setState] = React.useState<FindState>({ status: 'idle' })
  const run = () => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    find({}).then(
      () => setState({ status: 'idle' }),
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="sm" busy={state.status === 'saving' || props.view.busy} disabled={props.view.searches === 0} onClick={run}>
        Find backlinks
      </Button>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}

/**
 * What became of the backlinks, in two lines of plain figures, never tiles
 * (DESIGN.md, Backlinks): how many were written to, wrote back (and what),
 * went live or were lost, and the median days from writing to live.
 */
function OutreachLine(props: { outreach: BacklinksView['outreach'] }) {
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
    <p className="text-ash tabular-nums">
      {parts.join(' · ')}
      {answers.length > 0 && <span> · {answers.join(', ')}</span>}
    </p>
  )
}
