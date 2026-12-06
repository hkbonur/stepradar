import { api } from '@stepradar/convex/_generated/api'
import type { Doc, Id } from '@stepradar/convex/_generated/dataModel'
import { DRAFT_CHAT_LIMITS, askInFlight, sameDraft } from '@stepradar/shared'
import { CheckIcon } from '@phosphor-icons/react'
import { useMutation, useQuery } from 'convex/react'
import React from 'react'
import { SessionAway, type SessionState } from './open-item-parts'
import { Button, Collapsible, ErrorLine, Spinner, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'
import { useNow } from '@/lib/use-now'

/**
 * The draft chat on the open reply (DESIGN.md, Inbox; CONTEXT.md, "Draft
 * chat"): a plain transcript of what the operator asked about the draft and
 * what Claude answered, its questions back and any revised draft with Use
 * this draft, then the field to send the next message. One message waits at
 * a time; Claude reads the draft as the editor holds it when it is sent.
 */

type Turn = Doc<'draftChatTurns'>

/** How often the chat reads its clock: whether its last message still waits is read against it. */
const CLOCK_MS = 30_000

export function DraftChat(props: {
  replyId: Id<'replies'>
  draft: string
  session: SessionState
  onUse: (text: string, what: string) => void
}) {
  const turns = useQuery(api.private.draftChat.turns, { replyId: props.replyId })
  const send = useMutation(api.private.draftChat.send)
  const now = useNow(CLOCK_MS)
  const [message, setMessage] = React.useState('')
  const [state, setState] = React.useState<{ status: 'idle' } | { status: 'sending' } | { status: 'error'; message: string }>({
    status: 'idle',
  })
  const id = React.useId()
  const last = turns?.at(-1)
  const waiting = last?.answer.kind === 'waiting' && askInFlight(last.askedAt, now)
  const tooLong = message.trim().length > DRAFT_CHAT_LIMITS.message
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (message.trim() === '' || waiting || tooLong) return
    setState({ status: 'sending' })
    send({ replyId: props.replyId, message, draft: props.draft }).then(
      () => {
        setMessage('')
        setState({ status: 'idle' })
      },
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  return (
    <Collapsible
      summary="Talk it through with Claude"
      count={turns === undefined || turns.length === 0 ? undefined : turns.length}
      defaultOpen={turns !== undefined && turns.length > 0}
    >
      <div className="flex flex-col gap-3 pb-2 pl-5">
        <p className="text-xs text-ash">
          Claude reads the thread, its comments and rules, and the draft as it is above. It can change the draft or ask you back; it never
          posts.
        </p>
        {turns !== undefined && turns.length > 0 && (
          <ol aria-live="polite" className="flex flex-col gap-4">
            {turns.map((turn) => (
              <TurnView key={turn._id} turn={turn} now={now} draft={props.draft} session={props.session} onUse={props.onUse} />
            ))}
          </ol>
        )}
        <form onSubmit={submit} className="flex flex-col gap-2">
          <label htmlFor={id} className="sr-only">
            Your message to Claude about the draft
          </label>
          <Textarea
            id={id}
            value={message}
            rows={2}
            placeholder="Is this within the rules? Should it name the product? Make it shorter…"
            className="min-h-16"
            onChange={(event) => {
              setMessage(event.target.value)
              if (state.status === 'error') setState({ status: 'idle' })
            }}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit(event)
            }}
          />
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <Button type="submit" size="sm" busy={state.status === 'sending'} disabled={message.trim() === '' || waiting || tooLong}>
              Send
            </Button>
            <span className="text-xs text-ash">
              {waiting
                ? 'Claude answers one message at a time.'
                : tooLong
                  ? `At most ${DRAFT_CHAT_LIMITS.message} characters.`
                  : 'Send with ⌘ Enter.'}
            </span>
          </div>
          {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
        </form>
      </div>
    </Collapsible>
  )
}

/** One turn: the operator's words, then Claude's answer, its questions and its draft; or that it is thinking, or why it failed. */
function TurnView(props: { turn: Turn; now: number; draft: string; session: SessionState; onUse: (text: string, what: string) => void }) {
  const { turn } = props
  return (
    <li className="flex flex-col gap-2">
      <Said who="You">
        <p className="whitespace-pre-line">{turn.message}</p>
      </Said>
      <Answer turn={turn} now={props.now} draft={props.draft} session={props.session} onUse={props.onUse} />
    </li>
  )
}

function Answer(props: { turn: Turn; now: number; draft: string; session: SessionState; onUse: (text: string, what: string) => void }) {
  const { answer } = props.turn
  switch (answer.kind) {
    case 'waiting':
      if (!askInFlight(props.turn.askedAt, props.now))
        return <p className="text-xs text-ash">No answer came back. Send your message again.</p>
      return (
        <div className="flex flex-col gap-1" role="status">
          <p className="inline-flex items-center gap-2 text-[13px] text-graphite">
            <Spinner /> Claude is thinking…
          </p>
          <SessionAway session={props.session} />
        </div>
      )
    case 'failed':
      return <ErrorLine>Claude could not answer: {answer.error}</ErrorLine>
    case 'answered':
      return (
        <Said who="Claude">
          <div className="flex flex-col gap-2">
            <p className="whitespace-pre-line">{answer.message}</p>
            {answer.questions.length > 0 && (
              <div>
                <p className="text-xs font-semibold text-graphite">Claude asks you</p>
                <ul className="list-disc space-y-0.5 pl-5 marker:text-smoke">
                  {answer.questions.map((question) => (
                    <li key={question}>{question}</li>
                  ))}
                </ul>
              </div>
            )}
            {answer.draft !== undefined && <ProposedDraft draft={answer.draft} current={props.draft} onUse={props.onUse} />}
          </div>
        </Said>
      )
  }
}

/** Who said a turn's part, beside what they said: a transcript, not bubbles. */
function Said(props: { who: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[3.5rem_1fr] gap-x-3 text-[13px] leading-relaxed text-ink">
      <span className="pt-px text-xs font-semibold text-ash">{props.who}</span>
      <div className="min-w-0">{props.children}</div>
    </div>
  )
}

/** A revised draft Claude proposed, with Use this draft, which puts it into the editor; one that breaks a rule shows why instead. */
function ProposedDraft(props: {
  draft: { text: string; problems: string[] }
  current: string
  onUse: (text: string, what: string) => void
}) {
  const inDraft = sameDraft(props.draft.text, props.current)
  return (
    <div className="surface flex flex-col gap-2 px-3 py-2.5">
      <p className="text-xs font-semibold text-graphite">A revised draft</p>
      <p className="whitespace-pre-line">{props.draft.text}</p>
      {props.draft.problems.length > 0 ? (
        <ul className="space-y-0.5 text-xs text-signal-red-deep">
          {props.draft.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : inDraft ? (
        <span className="inline-flex items-center gap-1 self-start text-xs font-medium text-field-green-deep">
          <CheckIcon aria-hidden size={12} weight="bold" /> In your draft
        </span>
      ) : (
        <Button size="sm" className="self-start" onClick={() => props.onUse(props.draft.text, "Claude's revised draft")}>
          Use this draft
        </Button>
      )}
    </div>
  )
}
