/**
 * One of the account's own items as its platform reader lists it (CONTEXT.md,
 * "Item"): what the match reads, and what the account keeps of what it
 * posted, so the comments under it are read.
 */
export interface AccountItem {
  /** The platform's id of the item (a thread's root, where a reader folds a thread into it). */
  externalId: string
  /** One entry for a single item, several for a thread, root first. */
  parts: string[]
  postedAt: number
  /** The id of the post or comment it answers, as its platform writes it; null for an original. */
  parentId: string | null
  /** Where it is on its platform; null where the reader does not know its link. */
  url: string | null
  /** Where it was said: a subreddit, a forum's category; null where the platform has none. */
  community: string | null
}

/** What an item says, its parts in one text. */
export function itemTextOf(item: Pick<AccountItem, 'parts'>): string {
  return item.parts.join('\n\n')
}

/**
 * How a reply went out: the operator said they posted it, with no
 * link; gave its link; or the match found it among the account's own items
 * (CONTEXT.md, "Match"), at the platform's time, id and link. `at` is when it
 * went out. When the match found it is not kept: a found one is matched, and
 * the match looks for no other.
 */
export type Posted =
  | { kind: 'said'; at: number }
  | { kind: 'linked'; at: number; url: string; externalId: string }
  | { kind: 'found'; at: number; url?: string; externalId: string }

/** What went out where its platform names it: linked by the operator, or found by the match. */
export type PostedItem = Exclude<Posted, { kind: 'said' }>

/** What the operator's word that they posted a draft writes: with the link they gave (shared `parsePostedLink`), or without. */
export function saidPosted(at: number, link: { url: string; externalId: string } | null): Posted {
  return link === null ? { kind: 'said', at } : { kind: 'linked', at, ...link }
}

/** What the match writes on what it found: the item's time, id and link. */
export function foundPosted(item: AccountItem): Posted {
  return { kind: 'found', at: item.postedAt, externalId: item.externalId, ...(item.url === null ? {} : { url: item.url }) }
}

/** What went out, where its platform names it; null before it went out, or when the operator said so without a link, so nothing can read it. */
export function postedItemOf(posted: Posted | undefined): PostedItem | null {
  if (posted === undefined || posted.kind === 'said') return null
  return posted
}

/** When a reply went out; one at posted without `posted` is a bug. */
export function wentOutAt(row: { _id: string; posted?: Posted }): number {
  if (row.posted === undefined) throw new Error(`${row._id} went out, but says nothing of when`)
  return row.posted.at
}
