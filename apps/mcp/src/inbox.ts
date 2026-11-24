import { accountInWords, communityLabel, type Forum, type Platform } from '@stepradar/shared'

/**
 * The inbox as the session reads it (core/inbox.ts `inboxView`): the
 * blockers, then what waits, one line each with the id a tool acts on. Typed
 * by the fields it reads, so the inbox's own answer fits it as it is.
 */
export interface InboxText {
  blockers: readonly { title: string; text: string; command?: string }[]
  items: readonly {
    kind: 'reply' | 'comment' | 'switcher'
    id: string
    /** Null on a switcher found in a competitor community, which `place` names. */
    account: { platform: Platform; handle: string; forum?: Forum } | null
    /** Where it is in words: its community, or the competitor community's name. */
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

const KINDS = { reply: 'Reply draft', comment: 'Comment', switcher: 'Switcher' } as const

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
    const title = item.kind === 'switcher' ? item.title : quote(item.title)
    const after = item.answer === undefined ? item.summary : ANSWERS[item.answer]
    return `- ${item.id} · ${KINDS[item.kind]} · ${whereOf(item)}: ${title}${after === null ? '' : `; ${after}`}`
  })
  const lines = [
    ...(blockers.length === 0 ? [] : ['Blockers, only the operator can clear them:', ...blockers, '']),
    ...(items.length === 0 ? [] : [`Waiting for the operator: ${items.length}`, ...items]),
  ]
  return lines.length === 0 ? 'Nothing waits on the operator.' : lines.join('\n').trim()
}
