import { api } from '@stepradar/convex/_generated/api'
import { SEGMENT_ANGLES, likelihoodWords, segmentLanguageName, type SegmentText } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { OpenTitle, Said } from './open-item-parts'
import { SegmentForm, type SegmentDone } from './segment-form'
import { Alert, Button, Collapsible, ErrorLine } from './ui'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'

/**
 * The segment research and what it proposed (ADR 0021, decisions 1 to 3),
 * each open by itself beside the segments' list (prospect-segments.tsx):
 * Research segments has Claude's explorers and judge read the product, and
 * a proposed segment waits with the judge's likelihood and reason and its
 * approach until the operator keeps it, edits it first, or drops it; the
 * rest of what it says is folded. Nothing is searched for a proposed
 * segment.
 */

type View = FunctionReturnType<typeof api.private.prospects.list>
type Research = View['research']
export type Proposal = View['proposals'][number]

/** How a save of a proposed segment stands: its page and the segment chat's row say a failed one in place. */
export type Run = { status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }

/** A proposed segment's text, as the form edits it and the backend keeps it. */
export function proposalText(proposal: Proposal): SegmentText {
  const { who, need, language, country, searches, signs, writeTo, approach } = proposal
  return { who, need, language, country, searches, signs, writeTo, approach }
}

/** A proposed segment in a line of the list: the judge's read, then where it is. */
export function proposalRowMeta(proposal: Proposal): string {
  return `${likelihoodWords(proposal.likelihood)} · ${segmentLanguageName(proposal.language)} · ${proposal.country.toUpperCase()}`
}

/** The segment research in a line of the list: how the last one stands. */
export function researchRowMeta(research: Research): string {
  switch (research.kind) {
    case 'running':
      return 'Claude is researching…'
    case 'failed':
      return 'The last research failed'
    case 'done':
      return `Researched ${relativeTime(research.at)}`
    case 'none':
    case 'stopped':
      return 'Claude reads your product and proposes'
  }
}

/** Research segments, open: what it does, how the last one stands, and the button that runs one, or why none can run. */
export function ResearchDetail(props: { research: Research; proposed: number; cannot: string | null; titleId: string }) {
  return (
    <>
      <OpenTitle id={props.titleId}>Research segments</OpenTitle>
      <p className="max-w-[65ch] text-sm leading-relaxed text-graphite">
        {SEGMENT_ANGLES.length} explorers read your product and its website from different angles and propose the kinds of organization it
        is for, then a judge ranks them by how likely one becomes a customer. What they propose waits under Proposed, in place of what the
        last research left there.
      </p>
      <ResearchLine research={props.research} proposed={props.proposed} />
      {props.cannot === null ? <ResearchButton research={props.research} /> : <p className="text-[13px] text-ash">{props.cannot}</p>}
    </>
  )
}

/** Research segments now; busy while a research runs. */
function ResearchButton(props: { research: Research }) {
  const research = useMutation(api.private.prospects.research)
  const [state, setState] = React.useState<Run>({ status: 'idle' })
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        size="sm"
        variant="primary"
        busy={state.status === 'saving' || props.research.kind === 'running'}
        onClick={() => {
          if (state.status === 'saving') return
          setState({ status: 'saving' })
          research({}).then(
            () => setState({ status: 'idle' }),
            (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
          )
        }}
      >
        Research segments
      </Button>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}

/** How the segment research stands, in a line; a failed one is red until the next. */
function ResearchLine(props: { research: Research; proposed: number }) {
  const { research } = props
  const line = (text: string) => <p className="text-xs text-ash">{text}</p>
  switch (research.kind) {
    case 'none':
      return null
    case 'running':
      return line('Claude is researching segments. It takes a few minutes.')
    case 'stopped':
      return line('The last research stopped before it finished. Research segments to run another.')
    case 'failed':
      return (
        <Alert tone="danger" title="The last segment research failed">
          {research.error}
        </Alert>
      )
    case 'done':
      return line(
        `Researched ${relativeTime(research.at)} from your product${research.siteRead ? ' and its website' : ' (its website could not be read)'}.${props.proposed > 0 ? ' Keep the ones you want: nothing is searched for a proposed segment.' : ''}`
      )
  }
}

/**
 * A proposed segment, open: who, why they need the product, the judge's
 * read and the approach, the rest folded, and Keep, Edit and Drop. Edit
 * opens it in the form, where saving keeps it.
 */
export function ProposalDetail(props: { proposal: Proposal; titleId: string; onDone: (done: SegmentDone) => void }) {
  const { proposal } = props
  const saveSegment = useMutation(api.private.prospects.saveSegment)
  const dropProposal = useMutation(api.private.prospects.dropProposal)
  const [editing, setEditing] = React.useState(false)
  const [state, setState] = React.useState<Run>({ status: 'idle' })
  const text = proposalText(proposal)
  const rows = segmentRows(text)
  const send = (run: () => Promise<SegmentDone>) => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    run().then(props.onDone, (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) }))
  }
  const heading = <SegmentHeading standing="Proposed" text={text} titleId={props.titleId} />
  if (editing)
    return (
      <>
        {heading}
        <SegmentForm
          target={{ kind: 'proposal', id: proposal._id }}
          text={text}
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
        <p className="max-w-[65ch] text-sm leading-relaxed text-graphite">{proposal.need}</p>
        <Likelihood judged={proposal} />
        {proposal.approach !== '' && <Said who="Approach:">{proposal.approach}</Said>}
        <SegmentNotes rows={[rows.signs, rows.writeTo, rows.searches]} />
      </div>
      <div className="surface flex flex-col gap-1.5 px-3 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            variant="primary"
            busy={state.status === 'saving'}
            onClick={() =>
              send(async () => {
                const segmentId = await saveSegment({ proposalId: proposal._id, ...text })
                return { kind: 'saved', message: `Kept ${proposal.who}.`, segmentId }
              })
            }
          >
            Keep
          </Button>
          <Button size="sm" variant="outline" onClick={() => setEditing(true)}>
            Edit
          </Button>
          <span className="ml-auto">
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                send(async () => {
                  await dropProposal({ proposalId: proposal._id })
                  return { kind: 'gone', message: `Dropped ${proposal.who}.` }
                })
              }
            >
              Drop
            </Button>
          </span>
        </div>
        <p className="text-xs text-ash">Nothing is searched for it until you keep it.</p>
        {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      </div>
    </>
  )
}

/** What heads a segment open, kept or proposed: where it stands, its language and country, then who, as the open item's title. */
export function SegmentHeading(props: { standing: 'Kept' | 'Proposed'; text: SegmentText; titleId: string }) {
  const { text } = props
  return (
    <div className="flex flex-col gap-1.5">
      <p className="text-[13px] text-ash">
        {props.standing} · {segmentLanguageName(text.language)} · {text.country.toUpperCase()}
      </p>
      <OpenTitle id={props.titleId}>{text.who}</OpenTitle>
    </div>
  )
}

/** The research judge's read of a segment: how likely such an organization becomes a customer, and why. */
export function Likelihood(props: { judged: { likelihood: number; why: string } }) {
  return <Said who={`${likelihoodWords(props.judged.likelihood)}.`}>{props.judged.why}</Said>
}

type Row = { label: string; words: string }

/** What a segment says past who and why, each part under the name the page gives it. */
export function segmentRows(text: SegmentText): Record<'signs' | 'writeTo' | 'approach' | 'searches', Row> {
  return {
    signs: { label: 'Signs on their page', words: text.signs.join(' · ') },
    writeTo: { label: 'Who to write to', words: text.writeTo },
    approach: { label: 'Approach', words: text.approach },
    searches: { label: 'Prospect searches', words: text.searches.join(' · ') },
  }
}

/** The parts of a segment its page does not say outright, folded under Details. Nothing when it says none of them. */
export function SegmentNotes(props: { rows: Row[] }) {
  const rows = props.rows.filter((row) => row.words !== '')
  if (rows.length === 0) return null
  return (
    <Collapsible summary="Details">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 pb-1 pl-5 text-[13px]">
        {rows.map((row) => (
          <React.Fragment key={row.label}>
            <dt className="text-ash">{row.label}</dt>
            <dd className="min-w-0 text-graphite">{row.words}</dd>
          </React.Fragment>
        ))}
      </dl>
    </Collapsible>
  )
}
