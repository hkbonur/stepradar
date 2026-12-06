import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import {
  LISTEN_COMMAND,
  PROSPECT_SEARCH_LIMITS,
  SEGMENTS_MAX,
  SEGMENT_LANGUAGES,
  SEGMENT_LIMITS,
  segmentLanguageName,
  segmentProblem,
  segmentResultsWords,
  type SegmentText,
} from '@stepradar/shared'
import { useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { SearchPassLine } from './search-pass-line'
import { SegmentChat } from './segment-chat'
import { Likelihood, ProposalList, ResearchButton, ResearchLine, SegmentNotes, proposalText, segmentRows } from './segment-research'
import { Button, Collapsible, ErrorLine, Field, Input, SavedNote, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'
import { useInbox } from '@/lib/use-inbox'

/**
 * The segments (ADR 0020, decision 2; ADR 0021, decisions 2 to 4): each
 * kind of organization the product is for, with why, the language and
 * country, its prospect searches, and its signs, who to write to and
 * approach, each with Find prospects, how its last pass went and what came
 * of its prospects so far (ADR 0022, decision 4), the ones that answer
 * first. Under them, the segment chat (segment-chat.tsx), the segment
 * research and the proposed segments both left (segment-research.tsx): one
 * becomes a segment only when the operator keeps it.
 */

type View = FunctionReturnType<typeof api.private.prospects.list>
type Segment = View['segments'][number]

type Editing =
  | { kind: 'closed' }
  | { kind: 'new'; text: SegmentText; proposalId: Id<'segmentProposals'> | null }
  | { kind: 'edit'; id: Id<'segments'>; text: SegmentText }

const BLANK: SegmentText = { who: '', need: '', language: 'en', country: '', searches: [], signs: [], writeTo: '', approach: '' }

export function SegmentsSection(props: { view: View }) {
  const { segments, research, proposals } = props.view
  const [editing, setEditing] = React.useState<Editing>({ kind: 'closed' })
  const [saved, setSaved] = React.useState<string | null>(null)
  const session = useInbox()?.status.session
  const cannotResearch =
    session?.needed === true && !session.listening ? `The research comes from Claude Code: run ${LISTEN_COMMAND} in it.` : null
  const full = segments.length >= SEGMENTS_MAX
  const editProposal = (proposal: View['proposals'][number]) => {
    setSaved(null)
    setEditing({ kind: 'new', text: proposalText(proposal), proposalId: proposal._id })
  }
  return (
    <section aria-labelledby="segments" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[18rem]">
          <h2 id="segments" className="text-title">
            Segments
          </h2>
          <p className="mt-0.5 text-[13px] text-ash">
            Each kind of organization your product is for. Stepradar searches Google, signed out, in its language for their own sites.
          </p>
        </div>
        {editing.kind === 'closed' && (
          <div className="flex flex-wrap items-start gap-2">
            {cannotResearch === null && !full && <ResearchButton research={research} />}
            {!full && (
              <Button size="sm" variant="outline" onClick={() => setEditing({ kind: 'new', text: BLANK, proposalId: null })}>
                Add a segment
              </Button>
            )}
          </div>
        )}
      </div>
      {cannotResearch !== null && segments.length === 0 && <p className="text-xs text-ash">{cannotResearch}</p>}
      {saved !== null && <SavedNote>{saved}</SavedNote>}
      {editing.kind !== 'closed' && (
        <SegmentForm
          key={editing.kind === 'edit' ? editing.id : (editing.proposalId ?? 'new')}
          editing={editing}
          onClose={(message) => {
            setEditing({ kind: 'closed' })
            setSaved(message)
          }}
        />
      )}
      {/* What the operator keeps comes first, the ones that answer on top; finding more comes under it. */}
      <ul className="flex flex-col gap-3 empty:hidden">
        {segments.map((segment) => (
          <li key={segment._id}>
            <SegmentCard
              segment={segment}
              onEdit={() => {
                setSaved(null)
                setEditing({ kind: 'edit', id: segment._id, text: segment.text })
              }}
            />
          </li>
        ))}
      </ul>
      {segments.length === 0 && proposals.length === 0 && editing.kind === 'closed' && research.kind !== 'running' && (
        <p className="text-[13px] text-ash">
          No segments yet. Talk them through with Claude, have it research them from your product, or add your own.
        </p>
      )}
      {editing.kind === 'closed' && (
        <SegmentChat proposals={proposals} kept={segments.map((segment) => segment.who)} session={session} onEdit={editProposal} />
      )}
      <ResearchLine research={research} proposed={proposals.length} />
      {editing.kind === 'closed' && <ProposalList proposals={proposals} onEdit={editProposal} />}
    </section>
  )
}

/** The form a segment is written in: who, why, the language and country, its searches one a line, and folded, its signs, who to write to and its approach. */
function SegmentForm(props: { editing: Exclude<Editing, { kind: 'closed' }>; onClose: (message: string | null) => void }) {
  const { editing } = props
  const saveSegment = useMutation(api.private.prospects.saveSegment)
  const removeSegment = useMutation(api.private.prospects.removeSegment)
  const [text, setText] = React.useState({
    ...editing.text,
    searches: editing.text.searches.join('\n'),
    signs: editing.text.signs.join('\n'),
  })
  const [state, setState] = React.useState<{ status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }>({
    status: 'idle',
  })
  const segment = { ...text, searches: text.searches.split('\n'), signs: text.signs.split('\n') }
  const proposalId = editing.kind === 'new' ? editing.proposalId : null
  const target = editing.kind === 'edit' ? { segmentId: editing.id } : proposalId === null ? {} : { proposalId }
  const said = editing.text.signs.length > 0 || editing.text.writeTo !== '' || editing.text.approach !== ''
  const problem = segmentProblem(segment)
  const send = (run: () => Promise<unknown>, message: string) => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    run().then(
      () => props.onClose(message),
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  const save = () => send(() => saveSegment({ ...target, ...segment }), `${proposalId === null ? 'Saved' : 'Kept'} ${segment.who.trim()}.`)
  return (
    <form
      className="card flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
      noValidate
    >
      {proposalId !== null && <p className="text-xs text-ash">Proposed by Claude. Change anything, then keep it.</p>}
      <Field label="Who they are" hint="One kind of organization, specific enough to search for.">
        <Input
          value={text.who}
          placeholder="Norwegian university colleges"
          onChange={(event) => setText({ ...text, who: event.target.value })}
        />
      </Field>
      <Field label="Why they need your product" hint="The work that brings the problem it solves.">
        <Textarea
          rows={2}
          value={text.need}
          placeholder="Admissions collect documents and consent from applicants by email."
          onChange={(event) => setText({ ...text, need: event.target.value })}
        />
      </Field>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Language" hint="Its searches and emails are written in it.">
          <select className="field" value={text.language} onChange={(event) => setText({ ...text, language: event.target.value })}>
            {Object.entries(SEGMENT_LANGUAGES).map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Country" hint="Google is asked from it: its two-letter code.">
          <Input
            value={text.country}
            maxLength={2}
            placeholder="no"
            onChange={(event) => setText({ ...text, country: event.target.value })}
          />
        </Field>
      </div>
      <Field
        label="Prospect searches, one a line"
        hint={`Up to ${PROSPECT_SEARCH_LIMITS.count}, in its language: words that bring up the organizations’ own pages about that work.`}
      >
        <Textarea
          rows={5}
          className="font-mono text-xs"
          value={text.searches}
          placeholder="høgskole opptak dokumentasjon"
          onChange={(event) => setText({ ...text, searches: event.target.value })}
        />
      </Field>
      <Collapsible summary="Signs, who to write to and approach" defaultOpen={said}>
        <div className="flex flex-col gap-3">
          <Field
            label="Signs on their page, one a line"
            hint={`Up to ${SEGMENT_LIMITS.signs}: what an organization’s own page shows when it belongs. A pass’s readers look for them.`}
          >
            <Textarea
              rows={3}
              value={text.signs}
              placeholder="An application with documents to upload"
              onChange={(event) => setText({ ...text, signs: event.target.value })}
            />
          </Field>
          <Field label="Who to write to" hint="The role that owns that work there.">
            <Input
              value={text.writeTo}
              placeholder="The head of admissions"
              onChange={(event) => setText({ ...text, writeTo: event.target.value })}
            />
          </Field>
          <Field label="Approach" hint="How a first email to them opens, in a sentence or two. The writer reads it as advice.">
            <Textarea
              rows={2}
              value={text.approach}
              placeholder="Open with the documents their application asks for."
              onChange={(event) => setText({ ...text, approach: event.target.value })}
            />
          </Field>
        </div>
      </Collapsible>
      {problem !== null && <p className="text-xs text-ash">{problem}</p>}
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" variant="primary" busy={state.status === 'saving'} disabled={problem !== null}>
          {proposalId === null ? 'Save segment' : 'Keep segment'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => props.onClose(null)}>
          Cancel
        </Button>
        {editing.kind === 'edit' && (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            className="ml-auto"
            onClick={() => send(() => removeSegment({ segmentId: editing.id }), `Removed ${editing.text.who}.`)}
          >
            Remove segment
          </Button>
        )}
      </div>
    </form>
  )
}

/** One saved segment: who, the research judge's read where it has one, why, its language and searches, what else it says folded, its last pass, Find prospects and Edit. */
function SegmentCard(props: { segment: Segment; onEdit: () => void }) {
  const { segment } = props
  const rows = segmentRows(segment.text)
  return (
    <article className="card flex flex-col gap-2">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[18rem]">
          <h3 className="text-title text-ink">{segment.who}</h3>
          <p className="text-xs text-ash">
            {segmentLanguageName(segment.language)} · {segment.country.toUpperCase()} · {segment.searches.length} prospect{' '}
            {segment.searches.length === 1 ? 'search' : 'searches'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" onClick={props.onEdit}>
            Edit
          </Button>
          <FindButton segment={segment} />
        </div>
      </div>
      <SegmentResultsLine results={segment.results} />
      {segment.judged !== undefined && <Likelihood judged={segment.judged} />}
      <p className="text-sm text-graphite">{segment.need}</p>
      <ul className="gap-x-6 text-xs sm:columns-2">
        {segment.searches.map((search) => (
          <li key={search} className="truncate py-0.5 text-graphite" title={search}>
            {search}
          </li>
        ))}
      </ul>
      <SegmentNotes rows={[rows.signs, rows.writeTo, rows.approach]} />
      <SearchPassLine
        pass={segment.passView}
        name="prospect"
        again="Find prospects"
        next={segment.next.kind === 'at' ? segment.next.at : undefined}
      />
    </article>
  )
}

/** What came of the segment's prospects so far, in a line; darker once someone wrote back, so the segments that answer stand out. Nothing while none was found. */
function SegmentResultsLine(props: { results: Segment['results'] }) {
  const words = segmentResultsWords(props.results)
  if (words === null) return null
  return <p className={props.results.wroteBack > 0 ? 'text-[13px] font-medium text-ink' : 'text-[13px] text-graphite'}>{words}</p>
}

/** Find prospects for this segment now; not while its pass waits on Google or reads pages. */
function FindButton(props: { segment: Segment }) {
  const find = useMutation(api.private.prospects.find)
  const [state, setState] = React.useState<{ status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }>({
    status: 'idle',
  })
  const { passView } = props.segment
  const busy = passView.kind === 'waiting' || passView.kind === 'reading'
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="primary"
        busy={state.status === 'saving' || busy}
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
