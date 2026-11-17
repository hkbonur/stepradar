import { itemTextOf, postedItemOf } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'

/**
 * What went out: the account's replies posted since a time, as the match
 * looks at them and the Posted page lists them, with what the operator
 * posted without a draft.
 */

type Reader = { db: QueryCtx['db'] }

/** The account's replies posted since a time. */
export async function postedSince(ctx: Reader, accountId: Id<'accounts'>, since: number): Promise<Doc<'replies'>[]> {
  return ctx.db
    .query('replies')
    .withIndex('by_account_posted', (q) => q.eq('accountId', accountId).gte('posted.at', since))
    .collect()
}

/** What an item that went out says, where and when. */
interface PostedBase {
  postedAt: number
  url: string | null
  community: string | null
  /** The id the platform knows it by; the comments under it name it. Null for one marked posted without a link and not found yet. */
  externalId: string | null
}

/** Something that went out, as the Posted page lists it: a reply, or an item the operator posted without a draft. */
export type PostedItem =
  | (PostedBase & {
      kind: 'reply'
      _id: Id<'replies'>
      text: string
      /** What it answers: the thread's title, or its text where it has none. */
      answers: string
    })
  | (PostedBase & { kind: 'item'; _id: Id<'accountItems'>; text: string })

/** The replies that went out, newest first. */
export function postedItems(replies: Doc<'replies'>[]): PostedItem[] {
  const items = replies.flatMap((reply): PostedItem[] => {
    if (reply.posted === undefined) return []
    const item = postedItemOf(reply.posted)
    return [
      {
        kind: 'reply',
        _id: reply._id,
        text: reply.text,
        answers: reply.thread.title ?? reply.thread.text,
        postedAt: reply.posted.at,
        url: item?.url ?? null,
        community: reply.thread.community,
        externalId: item?.externalId ?? null,
      },
    ]
  })
  return items.sort((a, b) => b.postedAt - a.postedAt)
}

/**
 * The account's own items posted since `since` that no reply points at: what
 * the operator posted without a draft (CONTEXT.md, "Match"), as the reader
 * listed it.
 */
export async function itemsWithoutDraft(
  ctx: Reader,
  accountId: Id<'accounts'>,
  since: number,
  replies: Doc<'replies'>[]
): Promise<PostedItem[]> {
  const drafted = new Set(replies.flatMap((reply) => postedItemOf(reply.posted)?.externalId ?? []))
  const items = await ctx.db
    .query('accountItems')
    .withIndex('by_account_posted', (q) => q.eq('accountId', accountId).gte('postedAt', since))
    .collect()
  return items.flatMap((item): PostedItem[] => {
    if (drafted.has(item.externalId)) return []
    return [
      {
        kind: 'item',
        _id: item._id,
        text: itemTextOf(item),
        postedAt: item.postedAt,
        url: item.url ?? null,
        community: item.community ?? null,
        externalId: item.externalId,
      },
    ]
  })
}
