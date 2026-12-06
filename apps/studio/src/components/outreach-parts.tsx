import { BACKLINK_MESSAGE_LIMIT, BACKLINK_SUBJECT_LIMIT } from '@stepradar/shared'
import React from 'react'
import { CopyButton } from './copy-button'
import type { ItemActions } from './open-item-parts'
import { Input, MailButton, Textarea } from './ui'
import { errorMessage } from '@/lib/errors'

/**
 * What a backlink's card and a prospect's card share (ADR 0016, ADR 0020):
 * one action at a time with its error, and the drafted email the operator
 * sends from their own mailbox.
 */

type RunState = { status: 'idle' } | { status: 'saving'; action: string } | { status: 'error'; message: string }

/**
 * One action at a time on a backlink's or a prospect's card, and why the
 * last one failed. Each that went through is said through `actions`: in the
 * inbox the next item opens once one `leaves`, on its page a line says it.
 */
export function useCardRun(actions: ItemActions) {
  const [state, setState] = React.useState<RunState>({ status: 'idle' })
  const run = (action: string, send: () => Promise<unknown>, message: string, leaves: boolean) => {
    if (state.status === 'saving') return
    setState({ status: 'saving', action })
    send().then(
      () => {
        setState({ status: 'idle' })
        actions.done(message, leaves)
      },
      (caught: unknown) => setState({ status: 'error', message: errorMessage(caught) })
    )
  }
  return {
    run,
    busy: (action: string) => state.status === 'saving' && state.action === action,
    error: state.status === 'error' ? state.message : null,
  }
}

export type CardRun = ReturnType<typeof useCardRun>

/**
 * A drafted email to change, copy, or open in the operator's mail app
 * addressed `to` (null: no mail link), with its subject where it has one.
 * Stepradar sends nothing, and opening the mail app marks nothing. A new
 * draft replaces what the operator typed into the last one.
 */
export function MessageDraft(props: {
  message: { text: string; subject?: string; draftedAt: number }
  /** The box's only content: its rows run to the box's edges. Otherwise it is a box of its own among other lines. */
  flush?: boolean
  label: string
  to: string | null
  what: string
  fallbackSubject: string
}) {
  return <MessageEditor key={props.message.draftedAt} {...props} />
}

function MessageEditor(props: React.ComponentProps<typeof MessageDraft>) {
  const [text, setText] = React.useState(props.message.text)
  const [subject, setSubject] = React.useState(props.message.subject ?? null)
  const id = React.useId()
  const mailto =
    props.to === null
      ? null
      : `mailto:${props.to}?subject=${encodeURIComponent(subject ?? props.fallbackSubject)}&body=${encodeURIComponent(text)}`
  return (
    // The label row, the subject and the text split by hairlines, run to the edges of the box it fills or draws.
    <div className={props.flush ? '-mx-4 -my-3 flex flex-col' : 'flex flex-col rounded-lg border border-mist bg-paper'}>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3 pb-1">
        <label htmlFor={id} className="text-[13px] text-ash">
          {props.label}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <CopyButton size="sm" text={text} what={`your message to ${props.what}`} />
          {mailto !== null && <MailButton href={mailto}>Open in mail app</MailButton>}
        </div>
      </div>
      {subject !== null && (
        <div className="flex items-center gap-2 border-b border-paper-warm px-4">
          <label htmlFor={`${id}-subject`} className="shrink-0 text-[13px] text-ash">
            Subject
          </label>
          <Input
            id={`${id}-subject`}
            value={subject}
            maxLength={BACKLINK_SUBJECT_LIMIT * 2}
            className="h-9 flex-1 rounded-none border-0 px-0 text-sm font-medium focus:ring-0"
            onChange={(event) => setSubject(event.target.value)}
          />
          <CopyButton size="sm" text={subject} what="the subject" />
        </div>
      )}
      <Textarea
        id={id}
        value={text}
        rows={8}
        maxLength={BACKLINK_MESSAGE_LIMIT * 2}
        className="rounded-none border-0 bg-transparent px-4 pt-2.5 pb-3 text-sm leading-[1.6] focus:ring-0"
        onChange={(event) => setText(event.target.value)}
      />
    </div>
  )
}
