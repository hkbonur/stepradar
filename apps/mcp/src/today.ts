import type { api } from '@stepradar/convex/_generated/api'
import { accountTitle, communityLabel } from '@stepradar/shared'
import type { FunctionReturnType } from 'convex/server'

/** Today as the backend serves the studio (core/today.ts `todayView`). */
export type TodayView = FunctionReturnType<typeof api.private.today.view>

/** One line of what waits, with the id a tool takes to act on it. */
interface Waiting {
  id: string
  line: string
}

/** What waits on the operator, as the session reads it: each list with its ids, and how many there are in all. */
export interface WaitingToday {
  drafts: { shown: Waiting[]; total: number }
  unread: { shown: Waiting[]; total: number }
  comments: { shown: Waiting[]; total: number }
  switchers: { shown: Waiting[]; total: number }
  checklist: { total: number; first: string | null }
}

const quote = (text: string, length = 140): string => {
  const flat = text.replace(/\s+/g, ' ').trim()
  return flat.length > length ? `"${flat.slice(0, length - 1)}…"` : `"${flat}"`
}

/** Today, reduced to what the session lists: who, where, and the words, by id. */
export function waitingOf(view: TodayView): WaitingToday {
  const thread = (row: TodayView['drafts']['shown'][number]['reply'], account: TodayView['drafts']['shown'][number]['account']) => {
    const where = row.thread.community === null ? '' : ` in ${communityLabel(account.platform, row.thread.community)}`
    return `${accountTitle(account)}${where}: ${quote(row.thread.title ?? row.thread.text)}`
  }
  return {
    drafts: {
      total: view.drafts.total,
      shown: view.drafts.shown.map(({ reply, account }) => ({
        id: reply._id,
        line: `${thread(reply, account)}; draft ${quote(reply.text, 200)}`,
      })),
    },
    unread: {
      total: view.unread.total,
      shown: view.unread.shown.map(({ reply, account }) => ({ id: reply._id, line: `${thread(reply, account)}; ${reply.thread.url}` })),
    },
    comments: {
      total: view.comments.total,
      shown: view.comments.shown.map(({ comment, account }) => ({
        id: comment._id,
        line: `${accountTitle(account)}: ${comment.author.handle} wrote ${quote(comment.text)}`,
      })),
    },
    switchers: {
      total: view.switchers.total,
      shown: view.switchers.shown.map(({ switcher, account, who }) => ({
        id: switcher._id,
        line: `${accountTitle(account)}: ${who} is stuck with ${switcher.stuckWith.competitor}: ${switcher.stuckWith.problem}`,
      })),
    },
    checklist: view.checklist,
  }
}

/** Today in words, each line with the id a tool acts on. */
export function todayText(today: WaitingToday): string {
  const list = (title: string, items: { shown: Waiting[]; total: number }): string[] => {
    if (items.total === 0) return []
    const more = items.total > items.shown.length ? ` (${items.shown.length} of ${items.total} shown)` : ''
    return [`${title}: ${items.total}${more}`, ...items.shown.map((item) => `- ${item.id} · ${item.line}`), '']
  }
  const lines = [
    ...list('Drafts waiting for the operator', today.drafts),
    ...list('Threads found on the web, waiting to be read whole', today.unread),
    ...list('Comments waiting for an answer', today.comments),
    ...list('People stuck with a competitor', today.switchers),
  ]
  if (today.checklist.total > 0) lines.push(`Checklist: ${today.checklist.total} open, first: ${today.checklist.first ?? 'none'}`)
  return lines.length === 0 ? 'Nothing waits on the operator.' : lines.join('\n').trim()
}
