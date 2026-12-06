import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { PROSPECT_SEARCH_LIMITS, SEGMENT_LANGUAGES, SEGMENT_LIMITS, segmentProblem, type SegmentText } from '@stepradar/shared'
import { useMutation } from 'convex/react'
import React from 'react'
import { Button, Collapsible, ErrorLine, Field, Input, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'

/**
 * The form a segment is written in (ADR 0020, decision 2; ADR 0021,
 * decision 2): who, why, the language and country, its searches one a line,
 * and folded, its signs, who to write to and its approach. It saves a new
 * segment, one kept already, or a proposed one kept as edited.
 */

/** What the form saves to. */
export type SegmentTarget = { kind: 'new' } | { kind: 'segment'; id: Id<'segments'> } | { kind: 'proposal'; id: Id<'segmentProposals'> }

/** How a segment's form or its proposed segment's steps ended: saved or kept as a segment, gone, or left as it was. */
export type SegmentDone =
  | { kind: 'saved'; message: string; segmentId: Id<'segments'> }
  | { kind: 'gone'; message: string }
  | { kind: 'cancelled' }

export const BLANK_SEGMENT: SegmentText = {
  who: '',
  need: '',
  language: 'en',
  country: '',
  searches: [],
  signs: [],
  writeTo: '',
  approach: '',
}

export function SegmentForm(props: { target: SegmentTarget; text: SegmentText; onDone: (done: SegmentDone) => void }) {
  const { target } = props
  const saveSegment = useMutation(api.private.prospects.saveSegment)
  const removeSegment = useMutation(api.private.prospects.removeSegment)
  const [text, setText] = React.useState({
    ...props.text,
    searches: props.text.searches.join('\n'),
    signs: props.text.signs.join('\n'),
  })
  const [state, setState] = React.useState<{ status: 'idle' } | { status: 'saving' } | { status: 'error'; message: string }>({
    status: 'idle',
  })
  const segment = { ...text, searches: text.searches.split('\n'), signs: text.signs.split('\n') }
  const said = props.text.signs.length > 0 || props.text.writeTo !== '' || props.text.approach !== ''
  const problem = segmentProblem(segment)
  const send = (run: () => Promise<SegmentDone>) => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    run().then(props.onDone, (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) }))
  }
  const save = () =>
    send(async () => {
      const to = target.kind === 'segment' ? { segmentId: target.id } : target.kind === 'proposal' ? { proposalId: target.id } : {}
      const segmentId = await saveSegment({ ...to, ...segment })
      return { kind: 'saved', message: `${target.kind === 'proposal' ? 'Kept' : 'Saved'} ${segment.who.trim()}.`, segmentId }
    })
  return (
    <form
      className="card flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault()
        save()
      }}
      noValidate
    >
      {target.kind === 'proposal' && <p className="text-xs text-ash">Proposed by Claude. Change anything, then keep it.</p>}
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
          {target.kind === 'proposal' ? 'Keep segment' : 'Save segment'}
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={() => props.onDone({ kind: 'cancelled' })}>
          Cancel
        </Button>
        {target.kind === 'segment' && (
          <Button
            type="button"
            size="sm"
            variant="destructive"
            className="ml-auto"
            onClick={() =>
              send(async () => {
                await removeSegment({ segmentId: target.id })
                return { kind: 'gone', message: `Removed ${props.text.who}.` }
              })
            }
          >
            Remove segment
          </Button>
        )}
      </div>
    </form>
  )
}
