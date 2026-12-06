import React from 'react'
import { SessionAway, type SessionState } from './open-item-parts'
import { Button, ErrorLine, Spinner, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'

/**
 * What the draft chat (draft-chat.tsx) and the segment chat
 * (segment-chat.tsx) share: a plain transcript of who said what, Claude's
 * questions back, an answer that has not come, and the field the next
 * message is written in. One message waits at a time.
 */

/** Who said a turn's part, beside what they said: a transcript, not bubbles. */
export function Spoken(props: { who: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[3.5rem_1fr] gap-x-3 text-[13px] leading-relaxed text-ink">
      <span className="pt-px text-xs font-semibold text-ash">{props.who}</span>
      <div className="min-w-0">{props.children}</div>
    </div>
  )
}

/** The questions Claude asks the operator back; nothing when it asks none. */
export function AskedBack(props: { questions: string[] }) {
  if (props.questions.length === 0) return null
  return (
    <div>
      <p className="text-xs font-semibold text-graphite">Claude asks you</p>
      <ul className="list-disc space-y-0.5 pl-5 marker:text-smoke">
        {props.questions.map((question) => (
          <li key={question}>{question}</li>
        ))}
      </ul>
    </div>
  )
}

/** A turn with no answer to show: Claude is thinking, with what to do while no session listens; none came in time; or why it failed. */
export function Unanswered(props: {
  answer: { kind: 'waiting'; inFlight: boolean } | { kind: 'failed'; error: string }
  /** Whether Claude Code listens; undefined while the page does not know yet, and then nothing is said of it. */
  session: SessionState | undefined
}) {
  const { answer } = props
  if (answer.kind === 'failed') return <ErrorLine>Claude could not answer: {answer.error}</ErrorLine>
  if (!answer.inFlight) return <p className="text-xs text-ash">No answer came back. Send your message again.</p>
  return (
    <div className="flex flex-col gap-1" role="status">
      <p className="inline-flex items-center gap-2 text-[13px] text-graphite">
        <Spinner /> Claude is thinking…
      </p>
      {props.session !== undefined && <SessionAway session={props.session} />}
    </div>
  )
}

/** The field the next message is written in, sent with the button or ⌘ Enter; held while the last one waits for its answer. */
export function MessageField(props: {
  label: string
  placeholder: string
  /** How long a message may be. */
  limit: number
  /** Whether the last message still waits for Claude. */
  waiting: boolean
  send: (message: string) => Promise<unknown>
  /** What sits at the end of the row under the field. */
  aside?: React.ReactNode
}) {
  const [message, setMessage] = React.useState('')
  const [state, setState] = React.useState<{ status: 'idle' } | { status: 'sending' } | { status: 'error'; message: string }>({
    status: 'idle',
  })
  const id = React.useId()
  const tooLong = message.trim().length > props.limit
  const held = message.trim() === '' || props.waiting || tooLong
  const submit = (event: React.FormEvent) => {
    event.preventDefault()
    if (held || state.status === 'sending') return
    setState({ status: 'sending' })
    props.send(message).then(
      () => {
        setMessage('')
        setState({ status: 'idle' })
      },
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  return (
    <form onSubmit={submit} className="flex flex-col gap-2">
      <label htmlFor={id} className="sr-only">
        {props.label}
      </label>
      <Textarea
        id={id}
        value={message}
        rows={2}
        placeholder={props.placeholder}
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
        <Button type="submit" size="sm" busy={state.status === 'sending'} disabled={held}>
          Send
        </Button>
        <span className="text-xs text-ash">
          {props.waiting ? 'Claude answers one message at a time.' : tooLong ? `At most ${props.limit} characters.` : 'Send with ⌘ Enter.'}
        </span>
        {props.aside !== undefined && <span className="ml-auto">{props.aside}</span>}
      </div>
      {state.status === 'error' && <ErrorLine>{state.message}</ErrorLine>}
    </form>
  )
}
