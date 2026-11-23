import { api } from '@stepradar/convex/_generated/api'
import type { Doc } from '@stepradar/convex/_generated/dataModel'
import { useMutation } from 'convex/react'
import { cn } from '@/lib/cn'
import { ExternalLinkButton, LinkButton } from './ui'

type Item = Pick<Doc<'checklistItems'>, '_id' | 'accountId' | 'title' | 'action'>

/** Ticks the item off. */
export function ChecklistCheckbox(props: { item: Item; className: string }) {
  const complete = useMutation(api.private.checklist.complete)
  return (
    <input
      type="checkbox"
      className={cn('accent-ink', props.className)}
      aria-label={`Done: ${props.item.title}`}
      onChange={() => complete({ itemId: props.item._id })}
    />
  )
}

/** The item's action: open a page the operator acts on by hand, or learn the account's voice. */
export function ChecklistAction(props: { item: Item }) {
  const action = props.item.action
  if (action === undefined) return null
  switch (action.kind) {
    case 'visit':
      return (
        <ExternalLinkButton href={action.url} size="sm">
          Open
        </ExternalLinkButton>
      )
    case 'learn_voice':
      return (
        <LinkButton to="/accounts/$accountId/voice" params={{ accountId: props.item.accountId }} size="sm">
          Open voice
        </LinkButton>
      )
  }
}
