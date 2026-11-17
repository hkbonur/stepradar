import {
  type DiscussionPost,
  type HeardThread,
  type ImportedPost,
  type Platform,
  type ReplyThread,
  placeLabel,
  type PlatformPlace,
} from '@stepradar/shared'

/** What a search looks for: its terms, nothing older than `since`, the threads an answer can still reach. */
export interface SearchQuery {
  terms: string[]
  since: number
  limit: number
  /** Where to look: the account's communities, or everywhere when null. */
  communities: string[] | null
  /** The sponsor's name: people ask about it too, and a search hears them. */
  sponsorName: string
  /** The account's niche, which only the mock readers read, to make up threads about it when asked no term. */
  niche: string
  /**
   * The terms are names and phrases from the sponsor's profile, to find as
   * they are said: a competitor someone recommends, what people call what
   * the sponsor does. A reader that otherwise reads every new thread
   * whatever the terms (a Discourse forum) searches these, in topics and in
   * the answers under them.
   */
  named?: true
  /** The ids of posts the account read and dropped before (core/dropped.ts): a reader that reads a found post whole skips them first. */
  known?: ReadonlySet<string>
}

/** A thread a search found: what it said and where, how many answered it, and what it is about. */
export interface FoundThread extends ReplyThread {
  postedAt: number
  author: { handle: string; name: string }

  reach: number
  /** The platform's id of the post: a fullname (t3_…) on Reddit, an item id on Hacker News. */
  externalId: string
  comments: number
  /** What it is about: the query's terms that found it. */
  topics: string[]
}

/**
 * A thread read whole by its id, as the web search hands it to the listener
 * (ADR 0008): what a search found, with no reach read.
 */
export type WholeThread = Omit<FoundThread, 'reach' | 'topics'> & { reach: null }

/** A thread that names the account, heard to be answered. */
export type HeardMention = HeardThread & { origin: 'mention' }

/** Whose mentions to hear, and since when. */
export interface MentionsQuery {
  handle: string
  since: number
}

/** Whose own posts to read: the account, and the instant its newest post is dated just before. */
export interface ActivityQuery {
  handle: string
  /** Only what was posted since: the match reads the window it matches in, the history import everything (0). */
  since: number
  niche: string
  now: number
}

/**
 * Which of the account's items to read the comments under, by the platform's
 * ids, since when, and the ids of the comments already read, which a reader
 * that fetches comment by comment (Hacker News) skips.
 */
export interface CommentsQuery {
  items: string[]
  since: number
  known: ReadonlySet<string>
}

/** Someone's comment under one of the account's posts or replies. */
export interface PlatformComment {
  externalId: string
  /** The account's item it answers, by the platform's id. */
  parentId: string
  author: { handle: string; name: string }
  text: string
  url: string
  /** Where it was said: a subreddit, or Hacker News; null where the platform has none. */
  community: string | null
  at: number
}

/**
 * The provider for one platform, read only (CONTEXT.md, "Platform reader"):
 * nothing here posts, likes, votes or follows (ADR 0004). Each capability is
 * a method the reader has or lacks, and what it lacks is a manual step the
 * operator sees, never mock data.
 */
export interface PlatformReader {
  readonly platform: Platform
  readonly name: string
  /** Threads about the terms: what the listener answers. */
  readonly search?: (query: SearchQuery) => Promise<FoundThread[]>
  /** What is said to the account: posts that mention it and comments under its posts, newest first. */
  readonly mentions?: (query: MentionsQuery) => Promise<HeardMention[]>
  /** The account's own posts, newest first, a thread folded into its root as shared `parseXArchive` does: the history import. */
  readonly activity?: (query: ActivityQuery) => Promise<ImportedPost[]>
  /**
   * The comments under the account's items since a time: under each item
   * asked for (Hacker News), or every answer in the account's inbox (Reddit).
   */
  readonly comments?: (query: CommentsQuery) => Promise<PlatformComment[]>
  /** A community's rules, as text the classifier reads. */
  readonly rules?: (community: string) => Promise<string>
  /**
   * The rest of the discussion an item is in, oldest first, by the item's
   * id: the answers a thread already has, or the thread a comment is part
   * of. The writer reads it just before it writes, so a reply repeats
   * nothing already said. Null when the platform no longer shows the thread.
   */
  readonly discussion?: (externalId: string) => Promise<DiscussionPost[] | null>
  /**
   * Where a thread was said, by the platform's id, for a pasted link that
   * does not say: a forum's links name no category. Null where the thread
   * is in none.
   */
  readonly community?: (externalId: string) => Promise<string | null>
  /** The thread an id names, read whole; null when it is gone or takes no more answers (closed, archived, solved). */
  readonly thread?: (externalId: string) => Promise<WholeThread | null>
}

/** Every capability a reader may have, in the order of the contract above. */
export const READER_CAPABILITIES = [
  'search',
  'mentions',
  'activity',
  'comments',
  'rules',
  'community',
] as const satisfies readonly (keyof PlatformReader)[]

export type ReaderCapability = (typeof READER_CAPABILITIES)[number]

/** What a reader reads an account with once the operator connected it (core/connections.ts): the grant to refresh. */
export interface ReaderConnection {
  refreshToken: string
}

/**
 * The platform no longer accepts the account's grant: the operator revoked
 * it, or it lapsed. The caller stores the connection as revoked, so the
 * checklist asks to connect again (internal/connections.ts `readingAs`).
 */
export class ConnectionRevoked extends Error {}

/** What each capability reads, as a refusal names it. */
const CAPABILITY_WORDS: Record<ReaderCapability, string> = {
  search: 'threads to answer or learn from',
  mentions: 'what is said to the account',
  activity: "the account's own posts",
  comments: 'the comments under a post',
  rules: "a community's rules",
  community: 'where a thread was said',
}

/** The refusal for a step the account's platform reader cannot do: "Stepradar cannot read the account's own posts on X yet." */
export function cannotRead(place: PlatformPlace, capability: ReaderCapability): string {
  return `Stepradar cannot read ${CAPABILITY_WORDS[capability]} on ${placeLabel(place)} yet.`
}
