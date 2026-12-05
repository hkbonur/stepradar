import { api } from '@stepradar/convex/_generated/api'
import { WRITING_GUIDE_LABELS, WRITING_GUIDE_MAX, writingGuideProblem, type WritingGuideKind } from '@stepradar/shared'
import { useMutation, useQuery } from 'convex/react'
import React from 'react'
import { errorMessage } from '@/lib/errors'
import { CharacterCounter } from './character-counter'
import { Button, Card, Collapsible, ErrorLine, SavedNote, Skeleton, Textarea, type SaveState } from './ui'

/**
 * The writing guides (ADR 0016): for each kind of draft, the rules the
 * writer follows, Stepradar's or the operator's own. The operator edits one
 * and saves it as theirs, or goes back to Stepradar's.
 */
export function WritingGuidesCard() {
  const guides = useQuery(api.private.workspace.writingGuides, {})
  return (
    <Card
      title="Writing guides"
      description="The rules the writer follows for each kind of draft. Write your own, or keep Stepradar’s. The ground rules (disclosure, links, no payment for a link) still win."
    >
      {guides === undefined ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="divide-y divide-mist">
          {guides.map((guide) => (
            <div key={guide.kind} className="py-1">
              <Collapsible summary={WRITING_GUIDE_LABELS[guide.kind].title} meta={guide.own ? 'Yours' : 'Stepradar’s'}>
                <GuideForm kind={guide.kind} saved={guide.text} own={guide.own} />
              </Collapsible>
            </div>
          ))}
        </div>
      )}
    </Card>
  )
}

/** One guide's text, saved as the operator's own; "Saved" stays until the next edit. */
function GuideForm(props: { kind: WritingGuideKind; saved: string; own: boolean }) {
  const save = useMutation(api.private.workspace.saveWritingGuide)
  const reset = useMutation(api.private.workspace.resetWritingGuide)
  const [text, setText] = React.useState(props.saved)
  // What the form last took from the backend; null after a change, so it takes what Stepradar kept, even unchanged.
  const [shown, setShown] = React.useState<string | null>(props.saved)
  const [state, setState] = React.useState<SaveState>({ status: 'idle' })
  if (shown !== props.saved) {
    setShown(props.saved)
    setText(props.saved)
  }
  const id = React.useId()
  const problem = writingGuideProblem(text)
  const changed = text.trim() !== props.saved.trim()
  /** Runs one change of what is stored, which says in words what it did. */
  const run = async (change: () => Promise<string>) => {
    if (state.status === 'saving') return
    setState({ status: 'saving' })
    try {
      const message = await change()
      setShown(null)
      setState({ status: 'saved', message })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  return (
    <form
      className="space-y-2 pb-3"
      noValidate
      onSubmit={(event) => {
        event.preventDefault()
        if (problem !== null || !changed) return
        void run(async () => {
          await save({ kind: props.kind, text })
          return 'Saved as yours'
        })
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <label htmlFor={id} className="text-xs text-ash">
          {WRITING_GUIDE_LABELS[props.kind].covers}
        </label>
        <CharacterCounter id={`${id}-counter`} length={text.trim().length} limit={WRITING_GUIDE_MAX} />
      </div>
      <Textarea
        id={id}
        value={text}
        aria-invalid={problem !== null || undefined}
        aria-describedby={`${id}-counter`}
        className="min-h-40 font-mono text-[12px]"
        onChange={(event) => {
          setText(event.target.value)
          if (state.status !== 'saving') setState({ status: 'idle' })
        }}
      />
      {problem !== null && <p className="text-xs text-signal-red-deep">{problem}</p>}
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      <div className="flex flex-wrap items-center gap-3">
        <Button type="submit" size="sm" variant="primary" busy={state.status === 'saving'} disabled={problem !== null || !changed}>
          Save
        </Button>
        {props.own && (
          <Button
            size="sm"
            variant="ghost"
            onClick={() =>
              void run(async () => {
                await reset({ kind: props.kind })
                return 'Back to Stepradar’s guide'
              })
            }
          >
            Use Stepradar’s guide
          </Button>
        )}
        <span aria-live="polite">{state.status === 'saved' && <SavedNote>{state.message}</SavedNote>}</span>
      </div>
    </form>
  )
}
