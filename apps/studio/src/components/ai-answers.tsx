import { api } from '@stepradar/convex/_generated/api'
import {
  AI_QUESTION_LIMITS,
  aiAnswerPassWords,
  aiAnswerWords,
  aiQuestionsProblem,
  plural,
  tidySearches,
  type AiCitation,
} from '@stepradar/shared'
import { ArrowSquareOutIcon } from '@phosphor-icons/react'
import { useAction, useMutation } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { EditingNotes, SearchesEditor, useSearchesEditing } from './searches-editor'
import { Alert, Button, Card, ClampedText, Empty, ErrorLine, Skeleton } from './ui'
import { cn } from '@/lib/cn'
import { errorMessage } from '@/lib/errors'
import { formatDateTime, relativeTime } from '@/lib/format'
import { useNow } from '@/lib/use-now'
import { useStableQuery } from '@/lib/use-stable-query'

/**
 * AI answers (ADR 0015): what Google's AI Overview tells a signed-out
 * visitor for each AI question, whether it names the sponsor, and the pages
 * it cites, shown as measured. Ask now and how the last pass went head the
 * page; the AI questions to edit follow the answers.
 */

/** The clock steps every half minute: a pass waits on the extension for a minute or two. */
const CLOCK_MS = 30_000

type View = FunctionReturnType<typeof api.private.aiAnswers.list>
type Answer = View['questions'][number]['answers'][number]

/** The AI answers under the page's title: what they are with Ask now, the last pass, then each AI question's newest answer. */
export function AiAnswersBoard() {
  const now = useNow(CLOCK_MS)
  const view = useStableQuery(api.private.aiAnswers.list, { now: Math.floor(now / CLOCK_MS) * CLOCK_MS })
  return (
    <div className="flex flex-col gap-6">
      <header className="flex flex-col gap-2">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <p className="max-w-[62ch] min-w-0 flex-1 text-[13px] text-graphite">
            What Google’s AI Overview tells someone who asks your customers’ questions, read once a week, signed out. The pages it cites are
            the ones its answers are built from: being named there is how an answer comes to name you.
          </p>
          {view !== undefined && <AskButton view={view} />}
        </div>
        {view !== undefined && <PassLine view={view} />}
      </header>
      {view === undefined ? <Skeleton className="h-40" /> : <AnswerList view={view} />}
    </div>
  )
}

function AskButton(props: { view: View }) {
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
        disabled={props.view.questions.length === 0 || !props.view.readerReady}
        onClick={run}
      >
        Ask now
      </Button>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </div>
  )
}

/** How the last pass stands, in a line, and when the next asks; a failed one is red until a pass reads again. */
function PassLine(props: { view: View }) {
  const { pass, nextAt, readerReady, sponsorName } = props.view
  const line = (text: string) => <p className="text-xs text-ash">{text}</p>
  if (!readerReady) return line('Stepradar’s extension cannot read Google’s AI Overview yet: AI answers start with its next version.')
  const next = nextAt === null ? '' : ` Next ${relativeTime(nextAt)}.`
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
      return line(`${aiAnswerPassWords(pass, sponsorName)} ${relativeTime(pass.at)}.${next}`)
    case 'failed':
      return (
        <Alert tone="danger" title="The last AI answer pass failed">
          {pass.error}
        </Alert>
      )
  }
}

/** Each AI question with its newest AI answer, or what to do while there are none. */
function AnswerList(props: { view: View }) {
  const { questions, sponsorName } = props.view
  if (questions.length === 0)
    return <Empty>No AI questions yet. Propose AI questions has Claude write them from your product, or write your own.</Empty>
  return (
    <ul className="flex flex-col gap-3">
      {questions.map(({ question, answers }) => (
        <li key={question}>
          <QuestionCard question={question} answers={answers} sponsorName={sponsorName} />
        </li>
      ))}
    </ul>
  )
}

/** One AI question: what its newest AI answer names, how the one before stood, its text, and the pages it cites. */
function QuestionCard(props: { question: string; answers: Answer[]; sponsorName: string }) {
  const [newest, before] = props.answers
  return (
    <section className="surface flex flex-col gap-3 card-x py-4">
      <div className="flex flex-col gap-1">
        <h3 className="text-title text-ink">{props.question}</h3>
        {newest === undefined ? (
          <p className="text-xs text-ash">Not asked yet.</p>
        ) : (
          <AnswerVerdict answer={newest} before={before} sponsorName={props.sponsorName} />
        )}
      </div>
      {newest?.overview.kind === 'shown' && (
        <>
          <ClampedText text={newest.overview.text} more="Show the whole answer" className="text-[13px] text-graphite" />
          <Citations citations={newest.overview.citations} />
        </>
      )}
    </section>
  )
}

/** What the answer names, as measured, with when it was read and how the answer before it stood when that differs. */
function AnswerVerdict(props: { answer: Answer; before: Answer | undefined; sponsorName: string }) {
  const { answer, before, sponsorName } = props
  const words = aiAnswerWords(answer.overview, sponsorName)
  const beforeWords = before === undefined ? null : aiAnswerWords(before.overview, sponsorName)
  const named = answer.overview.kind === 'shown' && answer.overview.namesSponsor
  return (
    <p className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs">
      <span className={cn('inline-flex items-center gap-1.5 font-medium', named ? 'text-field-green-deep' : 'text-graphite')}>
        <span aria-hidden className={cn('size-1.5 rounded-full', named ? 'bg-field-green' : 'bg-fog')} />
        {words}
      </span>
      <span className="text-ash">read {relativeTime(answer.readAt)}</span>
      {beforeWords !== null && beforeWords !== words && <span className="text-ash">· the week before: {beforeWords}</span>}
    </p>
  )
}

/** The pages an AI answer cites, by host and title, each a link out; one the extension could not follow says why. */
function Citations(props: { citations: AiCitation[] }) {
  if (props.citations.length === 0) return <p className="text-xs text-ash">It cites no pages.</p>
  return (
    <div className="flex flex-col gap-1">
      <p className="eyebrow">
        Cites {props.citations.length} {plural(props.citations.length, 'page', 'pages')}
      </p>
      <ul className="flex flex-col gap-0.5 text-xs">
        {props.citations.map((citation) => (
          <li key={citation.link.kind === 'resolved' ? citation.link.url : citation.title} className="min-w-0">
            <CitationLine citation={citation} />
          </li>
        ))}
      </ul>
    </div>
  )
}

function CitationLine(props: { citation: AiCitation }) {
  const { title, link } = props.citation
  if (link.kind === 'unresolved')
    return (
      <span className="inline-flex max-w-full items-center gap-1.5 text-graphite" title={link.why}>
        <span className="truncate">{title}</span>
        <span className="shrink-0 text-ash">· not followed</span>
      </span>
    )
  return (
    <a
      href={link.url}
      target="_blank"
      rel="noreferrer"
      className="inline-flex max-w-full items-center gap-1.5 text-graphite underline decoration-fog underline-offset-2 hover:decoration-ink"
    >
      <span className="shrink-0 font-mono text-ink">{new URL(link.url).hostname.replace(/^www\./, '')}</span>
      <span className="truncate">{title}</span>
      <ArrowSquareOutIcon size={12} aria-hidden className="shrink-0" />
    </a>
  )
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
  if (props.saved.length === 0) return <p className="text-ash">None yet.</p>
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
