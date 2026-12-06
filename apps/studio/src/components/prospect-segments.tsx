import { api } from '@stepradar/convex/_generated/api'
import { LISTEN_COMMAND, SEGMENTS_MAX, segmentLanguageName, segmentResultsWords } from '@stepradar/shared'
import { useNavigate } from '@tanstack/react-router'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { BackToList, ItemGroup, ListDetail, usePageActions } from './list-detail'
import { OpenTitle } from './open-item-parts'
import { SearchPassLine } from './search-pass-line'
import { SegmentChat } from './segment-chat'
import { BLANK_SEGMENT, SegmentForm, type SegmentDone } from './segment-form'
import {
  Likelihood,
  ProposalDetail,
  ResearchDetail,
  SegmentNotes,
  proposalRowMeta,
  researchRowMeta,
  segmentRows,
  type Proposal,
} from './segment-research'
import { Button, Empty, ErrorLine } from './ui'
import { errorMessage } from '@/lib/errors'
import { useInbox } from '@/lib/use-inbox'

/**
 * The Segments tab (ADR 0020, decision 2; ADR 0021, decisions 2 to 4; ADR
 * 0022): a list beside the one thing open in it (DESIGN.md, List and
 * detail), so the operator reads one segment at a time. The list names the
 * segments kept, the ones that answer first, then the proposed segments
 * that wait, then the ways to find more: the segment chat
 * (segment-chat.tsx), the segment research (segment-research.tsx) and a
 * segment of the operator's own. A kept segment, open, says what came of
 * its prospects, why they need the product and how its last pass went, with
 * Find prospects.
 */

type View = FunctionReturnType<typeof api.private.prospects.list>
type Segment = View['segments'][number]

/** What is open beside the list: a kept segment, a proposed one, or one of the ways to find more, by the id the address names it with. */
type Open =
  | { kind: 'segment'; id: string; segment: Segment }
  | { kind: 'proposal'; id: string; proposal: Proposal }
  | { kind: 'chat'; id: 'chat' }
  | { kind: 'research'; id: 'research' }
  | { kind: 'new'; id: 'new' }

/** What the address opens: nothing for an id that names none of them, or a way to add a segment while no more can be kept. */
function openOf(view: View, id: string | undefined, full: boolean): Open | undefined {
  const segment = view.segments.find((one) => one._id === id)
  if (segment !== undefined) return { kind: 'segment', id: segment._id, segment }
  const proposal = view.proposals.find((one) => one._id === id)
  if (proposal !== undefined) return { kind: 'proposal', id: proposal._id, proposal }
  if (id === 'chat') return { kind: 'chat', id }
  if (full) return undefined
  if (id === 'research') return { kind: 'research', id }
  if (id === 'new') return { kind: 'new', id }
  return undefined
}

/** What opens by itself: the first kept segment, else the first proposed one, else the segment chat. */
function firstOf(view: View): Open {
  const [segment] = view.segments
  if (segment !== undefined) return { kind: 'segment', id: segment._id, segment }
  const [proposal] = view.proposals
  if (proposal !== undefined) return { kind: 'proposal', id: proposal._id, proposal }
  return { kind: 'chat', id: 'chat' }
}

function passRuns(segment: Segment): boolean {
  return segment.passView.kind === 'waiting' || segment.passView.kind === 'reading'
}

function segmentRowMeta(segment: Segment): string {
  if (passRuns(segment)) return 'Finding prospects…'
  return `${segmentResultsWords(segment.results) ?? 'No prospects yet'} · ${segmentLanguageName(segment.language)}`
}

export function SegmentsTab(props: { view: View; id: string | undefined }) {
  const { view } = props
  const { segments, proposals, research } = view
  const navigate = useNavigate()
  const page = usePageActions()
  const session = useInbox()?.status.session
  const full = segments.length >= SEGMENTS_MAX
  const chosen = openOf(view, props.id, full)
  const open = chosen ?? firstOf(view)
  const row = { id: open.id, chosen: chosen !== undefined }
  const titleId = `${open.id}-title`
  const show = (id: string | undefined) => void navigate({ to: '/prospects', search: { tab: 'segments', id } })
  /** Says how a step on the open segment ended, and opens the segment it saved, or the first once the open one is gone. */
  const done = (result: SegmentDone) => {
    if (result.kind === 'cancelled') return
    page.actions.done(result.message, false)
    show(result.kind === 'saved' ? result.segmentId : undefined)
  }
  const detail = () => {
    switch (open.kind) {
      case 'segment':
        return <SegmentDetail key={open.id} segment={open.segment} titleId={titleId} onDone={done} />
      case 'proposal':
        return <ProposalDetail key={open.id} proposal={open.proposal} titleId={titleId} onDone={done} />
      case 'chat':
        return <SegmentChat proposals={proposals} kept={segments.map((segment) => segment.who)} session={session} titleId={titleId} />
      case 'research':
        return (
          <ResearchDetail
            research={research}
            proposed={proposals.length}
            cannot={
              session?.needed === true && !session.listening ? `The research comes from Claude Code: run ${LISTEN_COMMAND} in it.` : null
            }
            titleId={titleId}
          />
        )
      case 'new':
        return (
          <>
            <OpenTitle id={titleId}>Add a segment</OpenTitle>
            <SegmentForm
              target={{ kind: 'new' }}
              text={BLANK_SEGMENT}
              onDone={(result) => (result.kind === 'cancelled' ? show(undefined) : done(result))}
            />
          </>
        )
    }
  }
  return (
    <>
      {page.line}
      <ListDetail
        label="Segments"
        chosen={chosen !== undefined}
        list={
          <>
            {segments.length === 0 && proposals.length === 0 && (
              <div className="p-3">
                <Empty>
                  No segments yet: each is a kind of organization your product is for. Talk them through with Claude, have it research them
                  from your product, or add your own.
                </Empty>
              </div>
            )}
            <ItemGroup
              name="Kept"
              to="/prospects"
              rows={segments.map((segment) => ({ id: segment._id, title: segment.who, meta: segmentRowMeta(segment) }))}
              open={row}
            />
            <ItemGroup
              name="Proposed"
              to="/prospects"
              rows={proposals.map((proposal) => ({ id: proposal._id, title: proposal.who, meta: proposalRowMeta(proposal) }))}
              open={row}
            />
            <ItemGroup
              name="Find more"
              to="/prospects"
              rows={[
                { id: 'chat', title: 'Talk it through with Claude', meta: 'It asks back and proposes segments' },
                ...(full
                  ? []
                  : [
                      { id: 'research', title: 'Research segments', meta: researchRowMeta(research) },
                      { id: 'new', title: 'Add your own', meta: 'Write a segment yourself' },
                    ]),
              ]}
              open={row}
            />
            {full && (
              <p className="px-3 pt-2 pb-2 text-xs text-ash">
                You keep {SEGMENTS_MAX} segments, the most Stepradar searches for. Remove one to keep another.
              </p>
            )}
          </>
        }
        detail={
          <>
            <BackToList to="/prospects">Every segment</BackToList>
            {detail()}
          </>
        }
      />
    </>
  )
}

/**
 * One kept segment, open: who, what came of its prospects so far, the
 * research judge's read where it has one, why they need the product, the
 * rest folded, then how its last pass went with Find prospects. Edit opens
 * it in the form.
 */
function SegmentDetail(props: { segment: Segment; titleId: string; onDone: (done: SegmentDone) => void }) {
  const { segment } = props
  const [editing, setEditing] = React.useState(false)
  const rows = segmentRows(segment.text)
  const results = segmentResultsWords(segment.results)
  const heading = (
    <div className="flex flex-col gap-1.5">
      <p className="text-[13px] text-ash">
        Kept · {segmentLanguageName(segment.language)} · {segment.country.toUpperCase()}
      </p>
      <OpenTitle id={props.titleId}>{segment.who}</OpenTitle>
    </div>
  )
  if (editing)
    return (
      <>
        {heading}
        <SegmentForm
          target={{ kind: 'segment', id: segment._id }}
          text={segment.text}
          onDone={(done) => {
            setEditing(false)
            props.onDone(done)
          }}
        />
      </>
    )
  return (
    <>
      {heading}
      <div className="flex flex-col gap-1.5">
        {/* Darker once someone wrote back, so a segment that answers stands out. */}
        {results !== null && (
          <p className={segment.results.wroteBack > 0 ? 'text-[13px] font-medium text-ink' : 'text-[13px] text-graphite'}>{results}</p>
        )}
        <p className="max-w-[65ch] text-sm leading-relaxed text-graphite">{segment.need}</p>
        {segment.judged !== undefined && <Likelihood judged={segment.judged} />}
        <SegmentNotes rows={[rows.signs, rows.writeTo, rows.approach, rows.searches]} />
      </div>
      <div className="surface flex flex-col gap-2 px-3 py-2.5">
        <SearchPassLine
          pass={segment.passView}
          name="prospect"
          again="Find prospects"
          next={segment.next.kind === 'at' ? segment.next.at : undefined}
        />
        <div className="flex flex-wrap items-center gap-2">
          <FindButton segment={segment} />
          <span className="ml-auto">
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              Edit
            </Button>
          </span>
        </div>
      </div>
    </>
  )
}

/** Find prospects for this segment now; not while its pass waits on Google or reads pages. */
function FindButton(props: { segment: Segment }) {
  const find = useMutation(api.private.prospects.find)
  const [state, setState] = React.useState<{ status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }>({
    status: 'idle',
  })
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        size="sm"
        variant="primary"
        busy={state.status === 'saving' || passRuns(props.segment)}
        onClick={() => {
          if (state.status === 'saving') return
          setState({ status: 'saving' })
          find({ segmentId: props.segment._id }).then(
            () => setState({ status: 'idle' }),
            (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
          )
        }}
      >
        Find prospects
      </Button>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}
