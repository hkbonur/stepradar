import { api } from '@stepradar/convex/_generated/api'
import type { Id } from '@stepradar/convex/_generated/dataModel'
import { AGENT_ROLE_LABELS, SIGNAL_SOURCE_LABELS, SUGGESTION_KIND_LABELS } from '@stepradar/shared'
import { useAction, useMutation, useQuery } from 'convex/react'
import type { FunctionReturnType } from 'convex/server'
import React from 'react'
import { Button, Card, Collapsible, ErrorLine, MockNote, Pill, Skeleton } from './ui'
import { errorMessage } from '@/lib/errors'
import { addDays, relativeTime, todayKey } from '@/lib/format'

type Round = NonNullable<FunctionReturnType<typeof api.private.suggestions.latest>>
type Suggestion = Round['suggestions'][number]

/**
 * Suggestions for one account (ADR 0006): the operator asks, the researcher,
 * the analyst and the writer discuss in turn, and a short list comes back,
 * each on a signal. Nothing is made until the operator takes one: a reply is
 * drafted like any thread they picked, a post is planned like any signal's.
 */
export function SuggestionsCard(props: { accountId: Id<'accounts'> }) {
  const round = useQuery(api.private.suggestions.latest, { accountId: props.accountId })
  const ask = useMutation(api.private.suggestions.ask)
  const [error, setError] = React.useState<string | null>(null)
  const [asking, setAsking] = React.useState(false)
  const discussing = round?.status.kind === 'discussing'
  const askNow = async () => {
    setAsking(true)
    setError(null)
    try {
      await ask({ accountId: props.accountId })
    } catch (caught) {
      setError(errorMessage(caught))
    } finally {
      setAsking(false)
    }
  }
  return (
    <Card
      title="Suggestions"
      description="Ask the agents what to answer or post next. They discuss the fresh signals against what the account already posted; nothing is made until you take one."
      actions={
        <Button size="sm" variant="primary" busy={asking || discussing} onClick={askNow}>
          {round ? 'Ask again' : 'Ask the agents'}
        </Button>
      }
      className="mb-4"
    >
      {round === undefined && <Skeleton className="h-10 rounded-lg" />}
      {error && <ErrorLine>{error}</ErrorLine>}
      {round?.status.kind === 'discussing' && (
        <p className="text-sm text-ash">The researcher, the analyst and the writer are discussing. This takes about a minute.</p>
      )}
      {round?.status.kind === 'failed' && <ErrorLine>The discussion failed: {round.status.error}</ErrorLine>}
      {round?.status.kind === 'ready' && <ReadyRound round={round} />}
    </Card>
  )
}

function ReadyRound(props: { round: Round }) {
  const { round } = props
  return (
    <div className="space-y-3">
      {round.suggestions.length === 0 && (
        <p className="text-sm text-ash">The agents found nothing worth your name right now. Their discussion says why.</p>
      )}
      {round.suggestions.length > 0 && (
        <ol className="divide-y divide-mist rounded-lg border border-mist">
          {round.suggestions.map((suggestion) => (
            <SuggestionRow key={suggestion.signalId} roundId={round._id} suggestion={suggestion} />
          ))}
        </ol>
      )}
      <Collapsible summary="The discussion" meta={`asked ${relativeTime(round.askedAt)}`}>
        <ol className="space-y-3 pt-2">
          {round.turns.map((turn) => (
            <li key={turn.agent} className="text-sm">
              <p className="text-xs font-medium text-graphite">{AGENT_ROLE_LABELS[turn.agent]}</p>
              <p className="mt-0.5 whitespace-pre-line text-graphite">{turn.text}</p>
            </li>
          ))}
        </ol>
      </Collapsible>
      <MockNote when={round.mock}>Mock providers: this discussion is a fixed text, not written by a model.</MockNote>
    </div>
  )
}

type TakeState = { status: 'idle' } | { status: 'taking' } | { status: 'error'; message: string }

function SuggestionRow(props: { roundId: Id<'suggestionRounds'>; suggestion: Suggestion }) {
  const { suggestion } = props
  const answerSignal = useAction(api.private.replies.answerSignal)
  const makePost = useMutation(api.private.signals.makePost)
  const taken = useMutation(api.private.suggestions.taken)
  const [state, setState] = React.useState<TakeState>({ status: 'idle' })
  const take = async () => {
    setState({ status: 'taking' })
    try {
      if (suggestion.kind === 'reply') await answerSignal({ signalId: suggestion.signalId })
      else await makePost({ signalId: suggestion.signalId, plannedFor: addDays(todayKey(), 1) })
      await taken({ roundId: props.roundId, signalId: suggestion.signalId })
      setState({ status: 'idle' })
    } catch (caught) {
      setState({ status: 'error', message: errorMessage(caught) })
    }
  }
  const signal = suggestion.signal
  return (
    <li className="grid gap-x-4 gap-y-2 px-3 py-3 sm:grid-cols-[minmax(0,1fr)_auto]">
      <div className="min-w-0">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
          <Pill tint={suggestion.kind === 'reply' ? 'ink' : 'fog'}>{SUGGESTION_KIND_LABELS[suggestion.kind]}</Pill>
          <span className="font-medium">{suggestion.title}</span>
        </p>
        <p className="mt-1 text-sm text-graphite">{suggestion.why}</p>
        {signal === null ? (
          <p className="mt-1 text-xs text-ash">Its signal aged out since the discussion.</p>
        ) : (
          <p className="mt-1 truncate text-xs text-ash">
            {SIGNAL_SOURCE_LABELS[signal.source]} ·{' '}
            {signal.source === 'problems' ? (
              signal.title
            ) : (
              <a
                href={signal.url}
                target="_blank"
                rel="noreferrer"
                className="underline decoration-fog hover:text-ink hover:decoration-ink"
              >
                {signal.title}
              </a>
            )}
          </p>
        )}
        {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
      </div>
      <div className="flex items-start">
        {suggestion.takenAt !== undefined ? (
          <span className="text-xs text-ash">
            {suggestion.kind === 'reply' ? 'Reply asked for: its draft comes on Today.' : 'Post planned for tomorrow.'}
          </span>
        ) : (
          <Button size="sm" disabled={signal === null} busy={state.status === 'taking'} onClick={take}>
            {suggestion.kind === 'reply' ? 'Draft the reply' : 'Plan the post'}
          </Button>
        )}
      </div>
    </li>
  )
}
