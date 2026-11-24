import { parsePostedLink, type PlatformPlace } from '@stepradar/shared'
import React from 'react'
import { cn } from '@/lib/cn'
import { Input } from './ui'

/**
 * The link to what the operator posted, checked as it is typed (shared
 * `parsePostedLink`): a link that names nothing of the operator's on the
 * account's platform, or on its forum, marks the field invalid
 * and says so under it, in a polite live region that stays mounted. Its
 * label is for a screen reader: the placeholder names the field on screen.
 */
export function PostedLinkField(props: {
  place: PlatformPlace
  label: string
  value: string
  onChange: (value: string) => void
  placeholder: string
  className?: string
}) {
  const id = React.useId()
  const link = parsePostedLink(props.place, props.value)
  const problem = link.kind === 'invalid' ? link.problem : null
  return (
    <div className={cn('flex flex-col gap-1.5', props.className)}>
      <label htmlFor={id} className="sr-only">
        {props.label}
      </label>
      <Input
        id={id}
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        placeholder={props.placeholder}
        aria-invalid={problem !== null}
        aria-describedby={`${id}-problem`}
      />
      <span id={`${id}-problem`} aria-live="polite" className="text-xs text-signal-red-deep">
        {problem}
      </span>
    </div>
  )
}
