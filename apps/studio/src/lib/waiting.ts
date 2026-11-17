import { plural } from './format'

/** How many of each list wait on the operator on Today. */
export interface Waiting {
  comments: number
  drafts: number
  unread: number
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
    { count: waiting.unread, one: 'thread found on the web', other: 'threads found on the web' },
    { count: waiting.switchers, one: 'person stuck with a competitor', other: 'people stuck with a competitor' },
  ].filter((part) => part.count > 0)
  const [first] = parts
  if (first === undefined) return 'Nothing waits on you.'
  const words = parts.map((part) => `${part.count} ${plural(part.count, part.one, part.other)}`)
  const last = words.pop()
  const listed = words.length === 0 ? last : `${words.join(', ')} and ${last}`
  return `${listed} ${parts.length === 1 && first.count === 1 ? 'waits' : 'wait'} on you.`
}

/** What the listeners made of the last day, as Today's lead says it after what waits. */
export interface Listened {
  kept: number
  dropped: number
  listening: boolean
}

/**
 * What the listeners read in the last day, in one sentence after what waits,
 * so a quiet day still says they listened: "In the last day the listeners
 * read 21 threads, kept none and dropped 21." Nothing when no account
 * listens.
 */
export function listenedLine(listened: Listened): string | null {
  if (!listened.listening) return null
  const read = listened.kept + listened.dropped
  if (read === 0) return 'The listeners found no new thread in the last day.'
  const kept = listened.kept === 0 ? 'kept none' : `kept ${listened.kept}`
  return `In the last day the listeners read ${read} new ${plural(read, 'thread', 'threads')}, ${kept} and dropped ${listened.dropped}.`
}
