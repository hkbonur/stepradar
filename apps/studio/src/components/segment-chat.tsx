import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import { SEGMENT_CHAT_LIMITS, askInFlight, likelihoodWords } from '@stepradar/shared'
import { useMutation, useQuery } from 'convex/react'
import React from 'react'
import { AskedBack, MessageField, Spoken, Unanswered } from './chat-parts'
import type { SessionState } from './open-item-parts'
import { proposalText, type Proposal, type Run } from './segment-research'
import { Button, Collapsible, ErrorLine } from './ui'
import { errorMessage } from '@/lib/errors'
import { useNow } from '@/lib/use-now'

/**
 * The segment chat over the segments (CONTEXT.md, "Segment chat"; ADR
 * 0022): a plain transcript of what the operator and Claude said about which
 * kinds of organization to write to, Claude's questions back, and under each
 * answer the proposed segments it dropped because the operator asked and the
 * segments it proposed, which are proposed segments already: Keep makes one a
 * segment, Edit opens it in the form first. The turns before the last few
 * are folded.
 */

type Turn = Doc<'segmentChatTurns'>

/** How often the chat reads its clock: whether its last message still waits is read against it. */
const CLOCK_MS = 30_000

/** How many of the newest turns show unfolded. */
const TURNS_SHOWN = 3

type Waiting = {
  /** The proposed segments that wait, and who the kept segments name: a segment an answer proposed is one, the other, or gone. */
  proposals: Proposal[]
  kept: readonly string[]
  onEdit: (proposal: Proposal) => void
}

export function SegmentChat(props: Waiting & { session: SessionState | undefined }) {
  const turns = useQuery(api.private.segmentChat.turns, {})
  const send = useMutation(api.private.segmentChat.send)
  const now = useNow(CLOCK_MS)
  const last = turns?.at(-1)
  const waiting = last?.answer.kind === 'waiting' && askInFlight(last.askedAt, now)
  const earlier = turns?.slice(0, -TURNS_SHOWN) ?? []
  const shown = turns?.slice(-TURNS_SHOWN) ?? []
  const turnList = (list: Turn[]) => (
    <ol className="flex flex-col gap-4">
      {list.map((turn) => (
        <li key={turn._id} className="flex flex-col gap-2">
          <Spoken who="You">
            <p className="whitespace-pre-line">{turn.message}</p>
          </Spoken>
          <Answer turn={turn} now={now} session={props.session} proposals={props.proposals} kept={props.kept} onEdit={props.onEdit} />
        </li>
      ))}
    </ol>
  )
  return (
    <section aria-labelledby="segment-chat" className="card flex flex-col gap-3">
      <div>
        <h3 id="segment-chat" className="text-title text-ink">
          Find segments with Claude
        </h3>
        <p className="mt-0.5 text-[13px] text-ash">
          Say who buys today, who you can reach, or a kind you have in mind. Claude knows your product and what each segment brought so far;
          it asks back and proposes segments, saved under Proposed until you keep them.
        </p>
      </div>
      {earlier.length > 0 && (
        <Collapsible summary="Earlier" count={earlier.length}>
          <div className="pb-2 pl-5">{turnList(earlier)}</div>
        </Collapsible>
      )}
      {shown.length > 0 && <div aria-live="polite">{turnList(shown)}</div>}
      <MessageField
        label="Your message to Claude about segments"
        placeholder="Accountants answer best so far. Who else chases clients for documents? Propose two kinds in Norway…"
        limit={SEGMENT_CHAT_LIMITS.message}
        waiting={waiting}
        send={(message) => send({ message })}
        aside={turns !== undefined && turns.length > 0 && !waiting ? <StartOver /> : undefined}
      />
    </section>
  )
}

/** Starts the chat over: the turns go, the proposed segments stay. */
function StartOver() {
  const startOver = useMutation(api.private.segmentChat.startOver)
  const [error, setError] = React.useState<string | null>(null)
  return (
    <span className="flex items-center gap-2">
      {error !== null && <ErrorLine>{error}</ErrorLine>}
      <Button size="sm" variant="ghost" onClick={() => void startOver({}).catch((caught: unknown) => setError(errorMessage(caught)))}>
        Start over
      </Button>
    </span>
  )
}

/** Claude's answer to a turn: what it said, its questions and the segments it proposed; or that it is thinking, or why it failed. */
function Answer(props: Waiting & { turn: Turn; now: number; session: SessionState | undefined }) {
  const { answer } = props.turn
  if (answer.kind === 'waiting')
    return <Unanswered answer={{ kind: 'waiting', inFlight: askInFlight(props.turn.askedAt, props.now) }} session={props.session} />
  if (answer.kind === 'failed') return <Unanswered answer={answer} session={props.session} />
  return (
    <Spoken who="Claude">
      <div className="flex flex-col gap-2">
        <p className="whitespace-pre-line">{answer.message}</p>
        <AskedBack questions={answer.questions} />
        {answer.dropped !== undefined && <p className="text-xs text-ash">Dropped as you asked: {answer.dropped.join(' · ')}</p>}
        {answer.proposed.length > 0 && (
          <ul aria-label="Segments Claude proposed" className="flex flex-col gap-1.5">
            {answer.proposed.map((entry) => (
              <li key={entry.proposalId}>
                <ProposedRow
                  who={entry.who}
                  proposal={props.proposals.find((proposal) => proposal._id === entry.proposalId)}
                  kept={props.kept.includes(entry.who)}
                  onEdit={props.onEdit}
                />
              </li>
            ))}
          </ul>
        )}
      </div>
    </Spoken>
  )
}

/**
 * One segment an answer proposed: while it waits, how likely Claude finds it, with Keep and Edit; after that only its
 * name, as kept when a segment names it, else as no longer proposed (dropped, changed, or kept under other words).
 */
function ProposedRow(props: { who: string; proposal: Proposal | undefined; kept: boolean; onEdit: (proposal: Proposal) => void }) {
  const { proposal } = props
  const saveSegment = useMutation(api.private.prospects.saveSegment)
  const [state, setState] = React.useState<Run>({ status: 'idle' })
  if (proposal === undefined)
    return (
      <p className="surface px-3 py-2 text-xs text-ash">
        {props.who} <span className="text-smoke">· {props.kept ? 'kept' : 'no longer proposed'}</span>
      </p>
    )
  const keep = () => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    // A proposal kept leaves the list, and this row turns to its name.
    saveSegment({ proposalId: proposal._id, ...proposalText(proposal) }).catch((caught: unknown) =>
      setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  return (
    <div className="surface flex flex-col gap-1 px-3 py-2">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5">
        <p className="min-w-0 flex-1 basis-[14rem] text-[13px] font-medium text-ink">
          {proposal.who} <span className="font-normal text-ash">· {likelihoodWords(proposal.likelihood)}</span>
        </p>
        <div className="flex items-center gap-2">
          <Button size="sm" variant="outline" onClick={() => props.onEdit(proposal)}>
            Edit
          </Button>
          <Button size="sm" variant="primary" busy={state.status === 'saving'} onClick={keep}>
            Keep
          </Button>
        </div>
      </div>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}
