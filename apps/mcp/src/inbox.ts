import { accountInWords, communityLabel, type Forum, type Platform } from '@stepradar/shared'

/**
 * The inbox as the session reads it (core/inbox.ts `inboxView`): the
 * blockers, then what waits, one line each with the id a tool acts on. Typed
 * by the fields it reads, so the inbox's own answer fits it as it is.
 */
export interface InboxText {
  blockers: readonly { title: string; text: string; command?: string }[]
  items: readonly {
    kind: 'reply' | 'comment' | 'switcher' | 'backlink' | 'prospect'
    id: string
    /** Null on a switcher found in a competitor community, on a backlink and on a prospect; `place` names where. */
    account: { platform: Platform; handle: string; forum?: Forum } | null
    /** Where it is in words: its community, the competitor community's name, or a backlink's or prospect's site. */
    place: string
    community: string | null
    title: string
    summary: string | null
    answer?: 'draft' | 'drafting' | 'replies_off' | 'paused'
  }[]
}

/** What a comment's answer is, in a few words after the comment. */
const ANSWERS = {
  draft: 'answer drafted',
  drafting: 'answer being drafted',
  replies_off: 'no answer coming: replies are off',
  paused: 'no answer coming: the account is paused',
} as const

const KINDS = { reply: 'Reply draft', comment: 'Comment', switcher: 'Switcher', backlink: 'Backlink', prospect: 'Prospect' } as const

const quote = (text: string, length = 140): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > length ? `"${flat.slice(0, length - 1)}…"` : `"${flat}"`
}

/** Whose an item is and where: the account and its community, or a competitor community's name where no account found it. */
function whereOf(item: InboxText['items'][number]): string {
  if (item.account === null) return `on ${item.place}`
  return `${accountInWords(item.account)}${item.community === null ? '' : ` in ${communityLabel(item.account.platform, item.community)}`}`
}

/** The inbox in words: the blockers first, then each item with its id, the one going stale soonest first. */
export function inboxText(inbox: InboxText): string {
  const blockers = inbox.blockers.map(
    (blocker) => `- ${blocker.title}: ${blocker.text}${blocker.command === undefined ? '' : ` ${blocker.command}`}`
  )
  const items = inbox.items.map((item) => {
    const title = item.kind === 'reply' || item.kind === 'comment' ? quote(item.title) : item.title
    const after = item.answer === undefined ? item.summary : ANSWERS[item.answer]
    return `- ${item.id} · ${KINDS[item.kind]} · ${whereOf(item)}: ${title}${after === null ? '' : `; ${after}`}`
  })
  const lines = [
    ...(blockers.length === 0 ? [] : ['Blockers, only the operator can clear them:', ...blockers, '']),
    ...(items.length === 0 ? [] : [`Waiting for the operator: ${items.length}`, ...items]),
  ]
  return lines.length === 0 ? 'Nothing waits on the operator.' : lines.join('\n').trim()
}

/** The daily summary as the backend hands it (core/summary.ts): the inbox, each item with when it goes stale, the time it was read and when the operator's day ends. */
export interface DailySummary {
  blockers: InboxText['blockers']
  items: readonly (InboxText['items'][number] & { staleAt: number | null })[]
  now: number
  endOfDay: number
}

/**
 * What the listening session tells the operator once a day (slice 70): how
 * much waits and how much goes stale before the day ends, then the inbox in
 * words, and where to go through it.
 */
export function dailySummaryText(summary: DailySummary): string {
  const waiting = summary.blockers.length + summary.items.length
  // Not yet stale, and stale before midnight: what the operator can still save today.
  const stale = summary.items.filter(
    (item) => item.staleAt !== null && item.staleAt > summary.now && item.staleAt < summary.endOfDay
  ).length
  const head =
    waiting === 0
      ? 'Nothing waits on you today.'
      : `${waiting} ${waiting === 1 ? 'waits' : 'wait'} on you${stale === 0 ? '' : `; ${stale} ${stale === 1 ? 'goes' : 'go'} stale today`}.`
  return [
    "Stepradar's daily summary. Tell the operator this in a few lines, then call model_wait again.",
    '',
    head,
    ...(waiting === 0 ? [] : [inboxText(summary), '', 'Open the studio, or run /stepradar:inbox to go through it here.']),
  ].join('\n')
}
