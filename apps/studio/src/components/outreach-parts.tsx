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
 * last one failed. In the inbox each that went through is said through
 * `actions` (the next item opens once one `leaves`); on its page (`actions`
 * null) the card itself shows what changed.
 */
export function useCardRun(actions: ItemActions | null) {
  const [state, setState] = React.useState<RunState>({ status: 'idle' })
  const run = (action: string, send: () => Promise<unknown>, message: string, leaves: boolean) => {
    if (state.status === 'saving') return
    setState({ status: 'saving', action })
    send().then(
      () => {
        setState({ status: 'idle' })
        actions?.done(message, leaves)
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
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <label htmlFor={id} className="text-[13px] font-medium">
          {props.label}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <CopyButton size="sm" text={text} what={`your message to ${props.what}`} />
          {mailto !== null && <MailButton href={mailto}>Open in mail app</MailButton>}
        </div>
      </div>
      {subject !== null && (
        <div className="flex items-center gap-2">
          <label htmlFor={`${id}-subject`} className="shrink-0 text-xs text-ash">
            Subject
          </label>
          <Input
            id={`${id}-subject`}
            value={subject}
            maxLength={BACKLINK_SUBJECT_LIMIT * 2}
            className="h-8 flex-1 bg-paper text-[13px]"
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
        className="bg-paper [border-color:var(--color-fog)] focus:[border-color:var(--color-ash)]"
        onChange={(event) => setText(event.target.value)}
      />
    </div>
  )
}
