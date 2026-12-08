import { api } from '@stepradar/convex/_generated/api'
import { AI_QUESTION_LIMITS, aiAnswerNames, aiAnswerPassWords, aiQuestionsProblem, plural, tidySearches } from '@stepradar/shared'
import { useAction, useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { AiAnswerChat, useAddToBacklinks, type Asked } from './ai-answer-chat'
import { BackToList, ItemRows, ListDetail, usePageActions } from './list-detail'
import { EditingNotes, SearchesEditor, useSearchesEditing } from './searches-editor'
import { Alert, Button, Card, ErrorLine } from './ui'
import { errorMessage } from '@/lib/errors'
import { formatDateTime, relativeTime } from '@/lib/format'

/**
 * AI answers (ADR 0015): what Google's AI Overview tells a signed-out
 * visitor for each AI question, shown as measured. The AI questions are a
 * list beside the one open in it (DESIGN.md, List and detail), which reads as
 * a chat (ai-answer-chat.tsx); how the last pass went sits under the list,
 * and Ask now in the page's bar.
 */

export type AiAnswersView = FunctionReturnType<typeof api.private.aiAnswers.list>

/** Ask now: an AI answer pass for every AI question; not while one runs, nor before any is saved. */
export function AskButton(props: { view: AiAnswersView }) {
  const ask = useMutation(api.private.aiAnswers.ask)
  const [state, setState] = React.useState<{ status: 'idle' } | { status: 'asking' } | { status: 'error'; message: string }>({
    status: 'idle',
  })
  const run = () => {
    if (state.status === 'asking') return
    setState({ status: 'asking' })
    ask({}).then(
      () => setState({ status: 'idle' }),
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        size="sm"
        variant="primary"
        busy={state.status === 'asking' || props.view.busy}
        disabled={props.view.questions.length === 0}
        onClick={run}
      >
        Ask now
      </Button>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}

/** The AI questions as a list, each with what its newest AI answer names, beside the one open; the address names it by its words. */
export function AiAnswersTab(props: { view: AiAnswersView; id: string | undefined }) {
  const { questions, sponsorName } = props.view
  const chosen = questions.find((asked) => asked.question === props.id)
  const open = chosen ?? questions[0]
  const row = open === undefined ? null : { id: open.question, chosen: chosen !== undefined }
  const page = usePageActions()
  const adding = useAddToBacklinks(page.say)
  return (
    <>
      {page.line}
      <ListDetail
        label="AI questions"
        open={row}
        list={
          <>
            <ItemRows
              to="/ai-answers"
              rows={questions.map((asked) => ({ id: asked.question, title: asked.question, meta: askedRowMeta(asked, sponsorName) }))}
              open={row}
              empty="No AI questions yet: what your customers would ask an AI assistant. Add them under Questions."
            />
            <div className="flex flex-col gap-1 px-3 pt-4 pb-2">
              <PassLine view={props.view} />
              <p className="text-xs text-ash">Read each week from Google’s AI Overview, signed out.</p>
            </div>
          </>
        }
        detail={
          open !== undefined && (
            <>
              <BackToList to="/ai-answers">Every AI question</BackToList>
              <AiAnswerChat key={open.question} asked={open} sponsorName={sponsorName} titleId="ai-answer-title" adding={adding} />
            </>
          )
        }
      />
    </>
  )
}

/**
 * An AI question in a line of the list: whether its newest AI answer names
 * the sponsor, and when it was read. Who else it names is said on the open
 * answer.
 */
function askedRowMeta(asked: Asked, sponsorName: string): string {
  const [newest] = asked.answers
  if (newest === undefined) return 'Not asked yet'
  return `${aiAnswerNames(newest.overview, sponsorName)} · ${relativeTime(newest.readAt)}`
}

/** How the last pass stands, in a line, and when the next asks; a failed one is red until a pass reads again. */
function PassLine(props: { view: AiAnswersView }) {
  const { pass, nextAt, sponsorName } = props.view
  const line = (text: string) => <p className="text-xs text-ash">{text}</p>
  const next = nextAt === null ? '' : ` Next pass ${relativeTime(nextAt)}.`
  switch (pass.kind) {
    case 'none':
      return line('No AI answer pass yet.')
    case 'waiting':
      return line(
        pass.claimed
          ? 'The extension is reading Google in an incognito window.'
          : 'Waiting for the extension to read Google: Chrome must be open with Stepradar’s extension.'
      )
    case 'reading':
      return line(`Reading what Google answered, since ${formatDateTime(pass.startedAt)}.`)
    case 'stopped':
      return line(`The last pass stopped before it finished. Ask now to run another.${next}`)
    case 'read':
      return line(`Last asked ${relativeTime(pass.at)}: ${aiAnswerPassWords(pass, sponsorName)}${next}`)
    case 'failed':
      return (
        <Alert tone="danger" title="The last AI answer pass failed">
          {pass.error}
        </Alert>
      )
  }
}

/**
 * The workspace's AI questions (ADR 0015, decision 2): what a customer would
 * ask an AI assistant. Propose has Claude write them from the product, its
 * website and its profile, into the editor; nothing is saved until the
 * operator saves.
 */
export function AiQuestionsCard(props: { saved: string[] }) {
  const setQuestions = useMutation(api.private.aiAnswers.setQuestions)
  const proposeQuestions = useAction(api.private.aiAnswers.proposeQuestions)
  const edit = useSearchesEditing({
    propose: async () => {
      const proposed = await proposeQuestions({})
      return { searches: proposed.questions, siteRead: proposed.siteRead }
    },
    noun: { one: 'AI question', many: 'AI questions' },
  })
  const { editing, proposal, cannotPropose } = edit
  return (
    <Card
      title="AI questions"
      count={props.saved.length}
      description="What your customers would ask an AI assistant, written the way they ask it."
      actions={
        editing === null && (
          <div className="flex flex-wrap items-center gap-2">
            {cannotPropose === null && (
              <Button size="sm" variant="outline" busy={proposal.status === 'proposing'} onClick={() => void edit.propose()}>
                Propose AI questions
              </Button>
            )}
            <Button size="sm" variant="outline" onClick={() => edit.open(props.saved.join('\n'))}>
              Edit AI questions
            </Button>
          </div>
        )
      }
    >
      <div className="text-xs">
        <EditingNotes editing={edit} />
        {editing === null ? (
          <SavedQuestions saved={props.saved} />
        ) : (
          <SearchesEditor
            editing={edit}
            text={editing.text}
            label="AI questions, one a line"
            placeholder="What's the best invoicing tool for freelancers?"
            problem={aiQuestionsProblem(editing.text.split('\n'))}
            hint={`One AI question a line, ${tidySearches(editing.text.split('\n')).length} of ${AI_QUESTION_LIMITS.count}, as a person asks it, without your product’s name.`}
            saveLabel="Save AI questions"
            proposeLabel="Propose AI questions"
            onSave={() =>
              void edit.store(async () => {
                const kept = await setQuestions({ questions: editing.text.split('\n') })
                return `Saved ${kept} ${plural(kept, 'AI question', 'AI questions')}.`
              })
            }
          />
        )}
      </div>
    </Card>
  )
}

function SavedQuestions(props: { saved: string[] }) {
  if (props.saved.length === 0)
    return <p className="text-ash">None yet. Propose AI questions has Claude write them from your product, or write your own.</p>
  return (
    <ul className="flex flex-col">
      {props.saved.map((question) => (
        <li key={question} className="truncate py-0.5 text-graphite" title={question}>
          {question}
        </li>
      ))}
    </ul>
  )
}
