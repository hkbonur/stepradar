import { CheckIcon } from '@phosphor-icons/react'
import React from 'react'
import { Button, Mono } from './ui'

type CopyState = { status: 'idle' } | { status: 'copied' } | { status: 'refused' }

/**
 * Copy, which says "Copied" with a check once the text is on the clipboard,
 * or that the browser refused it, so the operator selects it by hand. `what`
 * names what it copies for a screen reader ("the token").
 */
export function CopyButton(props: { text: string; what: string; size?: 'sm' | 'md' }) {
  const [state, setState] = React.useState<CopyState>({ status: 'idle' })
  const copy = () => {
    navigator.clipboard.writeText(props.text).then(
      () => setState({ status: 'copied' }),
      () => setState({ status: 'refused' })
    )
  }
  return (
    <span className="inline-flex items-center gap-2" aria-live="polite">
      <Button size={props.size ?? 'sm'} onClick={copy}>
        {state.status === 'copied' && <CheckIcon aria-hidden size={12} weight="bold" className="text-field-green-deep" />}
        {state.status === 'copied' ? 'Copied' : 'Copy'}
        <span className="sr-only"> {props.what}</span>
      </Button>
      {state.status === 'refused' && (
        <span className="text-xs text-signal-red-deep">The browser kept the clipboard: select it and copy.</span>
      )}
    </span>
  )
}

/** A command to run, in mono, with Copy beside it. */
export function CopyCommand(props: { command: string }) {
  return (
    <span className="flex flex-wrap items-center gap-2">
      <Mono className="rounded-md border border-mist bg-paper px-1.5 py-0.5 break-all">{props.command}</Mono>
      <CopyButton text={props.command} what="the command" />
    </span>
  )
}
