import { plural } from './format'

/** How many of each list wait on the operator on Today. */
export interface Waiting {
  comments: number
  drafts: number
  found: number
  switchers: number
}

/**
 * What waits on the operator, in one sentence for Today's lead: "10 reply
 * drafts and 1 person stuck with a competitor wait on you.", or "Nothing
 * waits on you." Each list is named only when something is in it.
 */
export function waitingLine(waiting: Waiting): string {
  const parts = [
    { count: waiting.comments, one: 'comment', other: 'comments' },
    { count: waiting.drafts, one: 'reply draft', other: 'reply drafts' },
    { count: waiting.found, one: 'thread found on the web', other: 'threads found on the web' },
    { count: waiting.switchers, one: 'person stuck with a competitor', other: 'people stuck with a competitor' },
  ].filter((part) => part.count > 0)
  const [first] = parts
  if (first === undefined) return 'Nothing waits on you.'
  const words = parts.map((part) => `${part.count} ${plural(part.count, part.one, part.other)}`)
  const last = words.pop()
  const listed = words.length === 0 ? last : `${words.join(', ')} and ${last}`
  return `${listed} ${parts.length === 1 && first.count === 1 ? 'waits' : 'wait'} on you.`
}
