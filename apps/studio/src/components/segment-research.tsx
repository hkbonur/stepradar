import { api } from '@stepradar/convex/_generated/api'
import { SEGMENT_ANGLES, likelihoodWords, segmentLanguageName, type SegmentText } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { Said } from './open-item-parts'
import { Alert, Button, Collapsible, ErrorLine } from './ui'
import { errorMessage } from '@/lib/errors'
import { relativeTime } from '@/lib/format'

/**
 * The segment research and what it proposed (ADR 0021, decisions 1 to 3):
 * Research segments has Claude's explorers and judge read the product, and
 * each proposed segment waits here with the judge's likelihood and reason
 * and its approach until the operator keeps it, opens it to edit first, or
 * drops it; the rest of what it says is folded. Nothing is searched for a
 * proposed segment.
 */

type View = FunctionReturnType<typeof api.private.prospects.list>
type Research = View['research']
export type Proposal = View['proposals'][number]

/** How a save of a proposed segment stands: its card and the segment chat's row say a failed one in place. */
export type Run = { status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }

/** A proposed segment's text, as the form edits it and the backend keeps it. */
export function proposalText(proposal: Proposal): SegmentText {
  const { who, need, language, country, searches, signs, writeTo, approach } = proposal
  return { who, need, language, country, searches, signs, writeTo, approach }
}

/** Research segments now; busy while a research runs. */
export function ResearchButton(props: { research: Research }) {
  const research = useMutation(api.private.prospects.research)
  const [state, setState] = React.useState<Run>({ status: 'idle' })
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="outline"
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
export function ResearchLine(props: { research: Research; proposed: number }) {
  const { research } = props
  const line = (text: string) => <p className="text-xs text-ash">{text}</p>
  switch (research.kind) {
    case 'none':
      return null
    case 'running':
      return line(
        `Claude is researching segments: ${SEGMENT_ANGLES.length} explorers read your product from different angles, then a judge ranks what they propose. It takes a few minutes.`
      )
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

/** The proposed segments, the most likely first, each to keep, edit first or drop. */
export function ProposalList(props: { proposals: Proposal[]; onEdit: (proposal: Proposal) => void }) {
  if (props.proposals.length === 0) return null
  return (
    <ul className="flex flex-col gap-3" aria-label="Proposed segments">
      {props.proposals.map((proposal) => (
        <li key={proposal._id}>
          <ProposalCard proposal={proposal} onEdit={() => props.onEdit(proposal)} />
        </li>
      ))}
    </ul>
  )
}

function ProposalCard(props: { proposal: Proposal; onEdit: () => void }) {
  const { proposal } = props
  const saveSegment = useMutation(api.private.prospects.saveSegment)
  const dropProposal = useMutation(api.private.prospects.dropProposal)
  const [state, setState] = React.useState<Run>({ status: 'idle' })
  const rows = segmentRows(proposalText(proposal))
  const send = (run: () => Promise<unknown>) => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    // A proposal kept or dropped leaves the list, and this card with it.
    run().catch((caught: unknown) => setState({ status: 'error', message: errorMessage(caught) }))
  }
  return (
    <article className="card flex flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[18rem]">
          <h3 className="text-title text-ink">{proposal.who}</h3>
          <p className="text-xs text-ash">
            Proposed · {segmentLanguageName(proposal.language)} · {proposal.country.toUpperCase()}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="ghost" onClick={() => send(() => dropProposal({ proposalId: proposal._id }))}>
            Drop
          </Button>
          <Button size="sm" variant="outline" onClick={props.onEdit}>
            Edit
          </Button>
          <Button
            size="sm"
            variant="primary"
            busy={state.status === 'saving'}
            onClick={() => send(() => saveSegment({ proposalId: proposal._id, ...proposalText(proposal) }))}
          >
            Keep
          </Button>
        </div>
      </div>
      <Likelihood judged={proposal} />
      {proposal.approach !== '' && <Said who="Approach:">{proposal.approach}</Said>}
      <SegmentNotes rows={[rows.need, rows.signs, rows.writeTo, rows.searches]} />
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </article>
  )
}

/** The research judge's read of a segment: how likely such an organization becomes a customer, and why. */
export function Likelihood(props: { judged: { likelihood: number; why: string } }) {
  return <Said who={`${likelihoodWords(props.judged.likelihood)}.`}>{props.judged.why}</Said>
}

type Row = { label: string; words: string }

/** What a segment says, each part under the name the page gives it. */
export function segmentRows(text: SegmentText): Record<'need' | 'signs' | 'writeTo' | 'approach' | 'searches', Row> {
  return {
    need: { label: 'Why they need it', words: text.need },
    signs: { label: 'Signs on their page', words: text.signs.join(' · ') },
    writeTo: { label: 'Who to write to', words: text.writeTo },
    approach: { label: 'Approach', words: text.approach },
    searches: { label: 'Prospect searches', words: text.searches.join(' · ') },
  }
}

/** The parts of a segment its card does not say outright, folded under Details. Nothing when it says none of them. */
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
