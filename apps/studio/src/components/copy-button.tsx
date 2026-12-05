import { CheckIcon } from '@phosphor-icons/react'
import React from 'react'
import { Button, Mono } from './ui'

type CopyState = { status: 'idle' } | { status: 'copied'; text: string } | { status: 'refused' }

/**
 * Copy, which says "Copied" with a check once the text is on the clipboard,
 * until the text changes from what it copied, or that the browser refused
 * it, so the operator selects it by hand. `what` names what it copies for a
 * screen reader ("the token"); `onCopied` follows a copy that went through.
 */
export function CopyButton(props: {
  text: string
  what: string
  size?: React.ComponentProps<typeof Button>['size']
  onCopied?: () => void
}) {
  const [state, setState] = React.useState<CopyState>({ status: 'idle' })
  const copied = state.status === 'copied' && state.text === props.text
  const copy = () => {
    const text = props.text
    navigator.clipboard.writeText(text).then(
      () => {
        setState({ status: 'copied', text })
        props.onCopied?.()
      },
      () => setState({ status: 'refused' })
    )
  }
  return (
    <span className="inline-flex items-center gap-2" aria-live="polite">
      <Button size={props.size ?? 'sm'} onClick={copy}>
        {copied && <CheckIcon aria-hidden size={12} weight="bold" className="text-field-green-deep" />}
        {copied ? 'Copied' : 'Copy'}
        <span className="sr-only"> {props.what}</span>
      </Button>
      {state.status === 'refused' && (
        <span className="text-xs text-signal-red-deep">The browser kept the clipboard: select it and copy.</span>
      )}
    </span>
  )
}

/** A command to run, or a path to paste (`what` says which to assistive tech), in mono, with Copy beside it. */
export function CopyCommand(props: { command: string; what?: string }) {
  return (
    // Copy stays beside the command, and a long path breaks inside its own box instead of pushing Copy under it.
    <span className="flex items-center gap-2">
      <Mono className="min-w-0 rounded-md border border-mist bg-paper px-1.5 py-0.5 break-all">{props.command}</Mono>
      <CopyButton text={props.command} what={props.what ?? 'the command'} />
    </span>
  )
}
