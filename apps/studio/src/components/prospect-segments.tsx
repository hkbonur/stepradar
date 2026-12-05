import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import {
  LISTEN_COMMAND,
  PROSPECT_SEARCH_LIMITS,
  SEGMENTS_MAX,
  SEGMENT_LANGUAGES,
  isSegmentLanguage,
  prospectPassWords,
  segmentProblem,
  type SegmentText,
} from '@stepradar/shared'
import { useAction, useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { Alert, Button, ErrorLine, Field, Input, SavedNote, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'
import { formatDateTime, relativeTime } from '@/lib/format'
import { useInbox } from '@/lib/use-inbox'

/**
 * The segments (ADR 0020, decision 2): each kind of organization the
 * product is for, with why, the language and country, and its prospect
 * searches, each with Find prospects and how its last pass went. Propose
 * has Claude write segments from the product into the form; nothing is
 * saved until the operator saves one.
 */

type View = FunctionReturnType<typeof api.private.prospects.list>
export type Segment = View['segments'][number]

type Editing =
  | { kind: 'closed' }
  | { kind: 'new'; text: SegmentText; proposed: boolean }
  | { kind: 'edit'; id: Id<'segments'>; text: SegmentText }

const BLANK: SegmentText = { who: '', need: '', language: 'en', country: '', searches: [] }

type Proposals =
  | { status: 'idle' }
  | { status: 'proposing' }
  | { status: 'shown'; segments: SegmentText[]; siteRead: boolean }
  | { status: 'error'; message: string }

export function SegmentsSection(props: { view: View }) {
  const { segments } = props.view
  const [editing, setEditing] = React.useState<Editing>({ kind: 'closed' })
  const [proposals, setProposals] = React.useState<Proposals>({ status: 'idle' })
  const [saved, setSaved] = React.useState<string | null>(null)
  const proposeSegments = useAction(api.private.prospects.proposeSegments)
  const session = useInbox()?.status.session
  const cannotPropose =
    session?.needed === true && !session.listening ? `Proposals come from Claude Code: run ${LISTEN_COMMAND} in it.` : null
  const propose = () => {
    if (proposals.status === 'proposing') return
    setProposals({ status: 'proposing' })
    proposeSegments({}).then(
      (proposed) => setProposals({ status: 'shown', ...proposed }),
      (caught: unknown) => setProposals({ status: 'error', message: errorMessage(caught) })
    )
  }
  const full = segments.length >= SEGMENTS_MAX
  return (
    <section aria-labelledby="segments" className="flex flex-col gap-3">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[18rem]">
          <h2 id="segments" className="text-title">
            Segments
          </h2>
          <p className="mt-0.5 text-xs text-ash">
            Each kind of organization your product is for. Stepradar searches Google, signed out, in its language for their own sites.
          </p>
        </div>
        {editing.kind === 'closed' && (
          <div className="flex flex-wrap items-center gap-2">
            {cannotPropose === null && !full && (
              <Button size="sm" variant="outline" busy={proposals.status === 'proposing'} onClick={propose}>
                Propose segments
              </Button>
            )}
            {!full && (
              <Button size="sm" variant="outline" onClick={() => setEditing({ kind: 'new', text: BLANK, proposed: false })}>
                Add a segment
              </Button>
            )}
          </div>
        )}
      </div>
      {cannotPropose !== null && segments.length === 0 && <p className="text-xs text-ash">{cannotPropose}</p>}
      {proposals.status === 'error' && <ErrorLine>{proposals.message}</ErrorLine>}
      {saved !== null && <SavedNote>{saved}</SavedNote>}
      {proposals.status === 'shown' && editing.kind === 'closed' && (
        <ProposalList
          proposals={proposals}
          onPick={(text) => setEditing({ kind: 'new', text, proposed: true })}
          onDismiss={() => setProposals({ status: 'idle' })}
        />
      )}
      {editing.kind !== 'closed' && (
        <SegmentForm
          key={editing.kind === 'edit' ? editing.id : 'new'}
          editing={editing}
          onClose={(message) => {
            setEditing({ kind: 'closed' })
            setSaved(message)
          }}
        />
      )}
      {segments.length === 0 && editing.kind === 'closed' && proposals.status !== 'shown' && (
        <p className="text-xs text-ash">No segments yet. Propose segments has Claude write them from your product, or add your own.</p>
      )}
      <ul className="flex flex-col gap-3">
        {segments.map((segment) => (
          <li key={segment._id}>
            <SegmentCard
              segment={segment}
              onEdit={() => {
                setSaved(null)
                setEditing({ kind: 'edit', id: segment._id, text: segmentText(segment) })
              }}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

function segmentText(segment: Segment): SegmentText {
  const { who, need, language, country, searches } = segment
  return { who, need, language, country, searches }
}

function languageName(code: string): string {
  return isSegmentLanguage(code) ? SEGMENT_LANGUAGES[code] : code
}

/** Claude's proposed segments, each to open in the form before it is saved. */
function ProposalList(props: {
  proposals: Extract<Proposals, { status: 'shown' }>
  onPick: (text: SegmentText) => void
  onDismiss: () => void
}) {
  const { segments, siteRead } = props.proposals
  return (
    <div className="surface card-x flex flex-col gap-3 py-4">
      <p className="text-xs text-ash">
        Claude proposed {segments.length} from your product{siteRead ? ' and its website' : ' (its website could not be read)'}. Open one to
        change it, then save.
      </p>
      <ul className="flex flex-col gap-2">
        {segments.map((segment) => (
          <li key={segment.who} className="flex flex-wrap items-start justify-between gap-2 border-t border-mist pt-2">
            <div className="min-w-0 flex-1 text-xs">
              <p className="font-medium text-ink">
                {segment.who}{' '}
                <span className="text-ash">
                  · {languageName(segment.language)} · {segment.country.toUpperCase()}
                </span>
              </p>
              <p className="text-graphite">{segment.need}</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => props.onPick(segment)}>
              Open
            </Button>
          </li>
        ))}
      </ul>
      <Button size="sm" variant="ghost" className="self-start" onClick={props.onDismiss}>
        Close
      </Button>
    </div>
  )
}

/** The form a segment is written in: who, why, the language and country, and its searches one a line. */
function SegmentForm(props: { editing: Exclude<Editing, { kind: 'closed' }>; onClose: (message: string | null) => void }) {
  const { editing } = props
  const saveSegment = useMutation(api.private.prospects.saveSegment)
  const removeSegment = useMutation(api.private.prospects.removeSegment)
  const [text, setText] = React.useState({ ...editing.text, searches: editing.text.searches.join('\n') })
  const [state, setState] = React.useState<{ status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }>({
    status: 'idle',
  })
  const segment = { ...text, searches: text.searches.split('\n') }
  const problem = segmentProblem(segment)
  const send = (run: () => Promise<unknown>, message: string) => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    run().then(
      () => props.onClose(message),
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  const save = () =>
    send(() => saveSegment({ ...(editing.kind === 'edit' ? { segmentId: editing.id } : {}), ...segment }), `Saved ${segment.who.trim()}.`)
  return (
    <form
      className="surface card-x flex flex-col gap-3 py-4"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
      noValidate
    >
      {editing.kind === 'new' && editing.proposed && <p className="text-xs text-ash">Proposed by Claude. Change anything, then save.</p>}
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
      {problem !== null && <p className="text-xs text-ash">{problem}</p>}
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="submit" size="sm" variant="primary" busy={state.status === 'saving'} disabled={problem !== null}>
          Save segment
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

/** One saved segment: who, why, its language and searches, its last pass, Find prospects and Edit. */
function SegmentCard(props: { segment: Segment; onEdit: () => void }) {
  const { segment } = props
  return (
    <article className="surface card-x flex flex-col gap-2 py-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1 basis-[18rem]">
          <h3 className="text-title text-ink">{segment.who}</h3>
          <p className="text-xs text-ash">
            {languageName(segment.language)} · {segment.country.toUpperCase()} · {segment.searches.length} prospect{' '}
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
      <p className="text-sm text-graphite">{segment.need}</p>
      <ul className="gap-x-6 text-xs sm:columns-2">
        {segment.searches.map((search) => (
          <li key={search} className="truncate py-0.5 font-mono text-graphite" title={search}>
            {search}
          </li>
        ))}
      </ul>
      <PassLine segment={segment} />
    </article>
  )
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

/** How the segment's last pass stands, in a line; a failed one is red until a pass reads again. */
function PassLine(props: { segment: Segment }) {
  const { passView: pass, next } = props.segment
  const line = (text: string) => <p className="text-xs text-ash">{text}</p>
  switch (pass.kind) {
    case 'none':
      return line('No prospect pass yet.')
    case 'waiting':
      return line(
        pass.claimed
          ? 'The extension is searching Google in an incognito window.'
          : 'Waiting for the extension to search Google: Chrome must be open with Stepradar’s extension.'
      )
    case 'reading':
      return line(`Reading the pages Google found, since ${formatDateTime(pass.startedAt)}.`)
    case 'stopped':
      return line('The last pass stopped before it finished. Find prospects to run another.')
    case 'read':
      return line(
        `${prospectPassWords(pass)} ${relativeTime(pass.at)}.${next.kind === 'at' ? ` Next by itself ${relativeTime(next.at)}.` : ''}`
      )
    case 'failed':
      return (
        <Alert tone="danger" title="The last prospect pass failed">
          {pass.error}
        </Alert>
      )
  }
}
