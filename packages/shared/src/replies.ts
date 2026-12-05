import type { GooglePlace } from './backlink-pass'
import { PLATFORM_IN_WORDS, X_POST_LIMIT, xLength, type Platform } from './platforms'

/**
 * Replies: the listener finds threads with a customer in them on the
 * account's platform, the writer drafts a full reply the operator rewrites or
 * passes on the thread within the account's daily reply budget, the judge
 * reads it, and the operator posts the reply by hand and says so, or, on
 * Reddit, presses Submit, which has the extension post it as approved
 * (ADR 0009). Stepradar never likes, votes or follows.
 */

/**
 * Where the thread a reply answers came from: a comment under one of the
 * account's own items, a thread the listener found by searching its
 * platform, or a ranked thread (ADR 0018), one Google shows on its first
 * page for a backlink search or cites in an AI answer, however old.
 */
export const REPLY_ORIGINS = ['comment', 'search', 'ranked'] as const
export type ReplyOrigin = (typeof REPLY_ORIGINS)[number]

/** Whether Stepradar found the thread itself, on the platform or on Google: nobody spoke to the account, and only a customer's thread is kept (ADR 0007). */
export function foundByListener(origin: ReplyOrigin): origin is FoundOrigin {
  return origin === 'search' || origin === 'ranked'
}

/**
 * Heard: found, not written yet. Draft: written, waiting for the operator to
 * post it. Posted: the operator posted it and said so, or the match found
 * it; a posted reply is final. Skipped: the writer, a rule, the judge, the
 * sponsor filter or the operator passed on it, or the draft went stale.
 */
export const REPLY_STATUSES = ['heard', 'draft', 'posted', 'skipped'] as const
export type ReplyStatus = (typeof REPLY_STATUSES)[number]

export const REPLY_STATUS_LABELS: Record<ReplyStatus, string> = {
  heard: 'Being written',
  draft: 'Waiting for you',
  posted: 'Posted',
  skipped: 'Skipped',
}

interface ReplyEventRule {
  from: readonly ReplyStatus[]
  to: ReplyStatus
  /** What the operator reads when the event comes from another status. An agent's events have none: that would be a bug. */
  refusal?: (at: string) => string
}

/**
 * What can happen to a reply, from which statuses, and where it goes: the
 * one table core/replies.ts `moveReply` moves a reply by. `at` is the
 * status's label in lower case.
 */
export const REPLY_EVENTS = {
  written: { from: ['heard'], to: 'draft' },
  passed: { from: ['heard'], to: 'skipped' },
  stale: { from: ['heard', 'draft'], to: 'skipped' },
  posted: { from: ['draft'], to: 'posted', refusal: (at) => `This reply is ${at}; only a reply waiting for you can be marked posted.` },
  skipped: { from: ['draft'], to: 'skipped', refusal: (at) => `This reply is ${at}; only one waiting for you can be skipped.` },
  asked: { from: ['skipped'], to: 'heard', refusal: () => 'Only a post the account passed on can be asked for again.' },
  // The match found it among the account's own items: a draft goes out, a reply marked posted gets the platform's words.
  matched: { from: ['draft', 'posted'], to: 'posted' },
} as const satisfies Record<string, ReplyEventRule>

export type ReplyEventType = keyof typeof REPLY_EVENTS

export function canApplyReply(status: ReplyStatus, event: ReplyEventType): boolean {
  const from: readonly ReplyStatus[] = REPLY_EVENTS[event].from
  return from.includes(status)
}

/**
 * Why the operator passed on a draft. Not a customer and a reply the
 * operator posted are the examples the classifier reads next time (ADR 0008);
 * the others say the thread was a customer's, in the wrong place or too late.
 */
export const SKIP_WHYS = ['not_a_customer', 'wrong_place', 'already_answered', 'other'] as const
export type SkipWhy = (typeof SKIP_WHYS)[number]

export const SKIP_WHY_LABELS: Record<SkipWhy, string> = {
  not_a_customer: 'Not a customer',
  wrong_place: 'Wrong place',
  already_answered: 'Already answered',
  other: 'Another reason',
}

/** How many threads the operator judged the classifier reads as examples, of each verdict. */
export const CLASSIFIER_EXAMPLES_PER_VERDICT = 4

/** How much of a judged thread the classifier reads as an example, in characters. */
export const CLASSIFIER_EXAMPLE_TEXT_MAX = 400

/** How many reply drafts the writer prepares for an account a day. Zero turns listening off. */
export const REPLIES_PER_DAY_MIN = 0
export const REPLIES_PER_DAY_MAX = 20
export const REPLIES_PER_DAY_DEFAULT = 5

/** The sponsor dial (CONTEXT.md): the share of an account's replies over seven days that may name the sponsor unasked, the same for every account. */
export const SPONSOR_DIAL = 0.1

const HOUR_MS = 3_600_000

/**
 * How long a thread is worth answering (`freshFrom`). A found thread keeps three
 * days on every platform (ADR 0007, amended 2026-11-24): the person who asked
 * for a tool is told of each answer and still reads it days later, and a
 * search for a buyer's words finds few posts in any one day. A comment keeps two.
 * A ranked thread keeps a week from when it was heard (ADR 0018): its
 * readers come from Google whatever its age, until a weekly pass finds it
 * again or not.
 */
export const REPLY_FRESH_MS = {
  comment: 48 * HOUR_MS,
  search: 72 * HOUR_MS,
  ranked: 7 * 24 * HOUR_MS,
} as const satisfies Record<ReplyOrigin, number>

/** Where a found thread came from: the listener's search on the platform, or Google's first page. */
export type FoundOrigin = Extract<ReplyOrigin, 'search' | 'ranked'>

/**
 * When a thread's freshness (REPLY_FRESH_MS) starts running out: when it was
 * posted, or, for a ranked thread, when it was heard, since its age keeps
 * no reader from Google; null where the thread says no time.
 */
export function freshFrom(reply: { origin: ReplyOrigin; heardAt: number; thread: { postedAt: number | null } }): number | null {
  return reply.origin === 'ranked' ? reply.heardAt : reply.thread.postedAt
}

/**
 * How long the listener remembers a found thread the classifier dropped
 * (CONTEXT.md, "Dropped thread"), so it reads each one once: for as long as
 * the search still looks back to it (REPLY_FRESH_MS.search), and a day more,
 * since a forum's search filters by the day.
 */
export const DROPPED_KEEP_MS = REPLY_FRESH_MS.search + 24 * HOUR_MS

/**
 * Written first and outside the day's reply budget: what the operator asked
 * for, an answer to a comment, a conversation the account is already in,
 * and a ranked thread, of which a weekly pass finds a few (ADR 0018).
 */
export function answersFirst(reply: { operatorAsked: boolean; origin: ReplyOrigin }): boolean {
  return reply.operatorAsked || reply.origin === 'comment' || reply.origin === 'ranked'
}

/**
 * How much a waiting draft deserves the operator's next minute, from 0 to 1:
 * the classifier's score, which says how likely its author is to need the
 * sponsor, weighed by how much of the thread's freshness is left
 * (REPLY_FRESH_MS). A thread with no posting time keeps its whole score.
 */
export function draftRank(
  reply: { origin: ReplyOrigin; heardAt: number; fit: HeardFit; thread: { postedAt: number | null } },
  now: number
): number {
  const from = freshFrom(reply)
  if (from === null) return reply.fit.score
  return reply.fit.score * Math.max(0, 1 - (now - from) / REPLY_FRESH_MS[reply.origin])
}

/** The least a draft waits before it goes stale, even on a thread past its freshness (`staleAt`). */
export const DRAFT_STALE_MS = 24 * HOUR_MS

/**
 * How far back the match reads the account's posts, which is also how long
 * a draft the operator opened waits before it asks for its link: a comment
 * from it would have been found by then.
 */
export const MATCH_WINDOW_MS = 48 * HOUR_MS

/** A draft the operator opened may be out already, so it waits this long before it goes stale, asking for its link. */
export const OPENED_DRAFT_STALE_MS = 7 * 24 * HOUR_MS

type WaitingTimes = { heardAt: number; writtenAt?: number; openedAt?: number }

/**
 * When a reply that waits goes stale: OPENED_DRAFT_STALE_MS after the
 * operator last opened it, else DRAFT_STALE_MS after it was written (or
 * heard when it was not written yet), or when its thread stops being worth
 * answering (REPLY_FRESH_MS), whichever comes later: a thread found on its
 * first day keeps its draft for its three days.
 */
export function staleAt(reply: WaitingTimes & { origin: ReplyOrigin; thread: { postedAt: number | null } }): number {
  if (reply.openedAt !== undefined) return reply.openedAt + OPENED_DRAFT_STALE_MS
  const waited = (reply.writtenAt ?? reply.heardAt) + DRAFT_STALE_MS
  const from = freshFrom(reply)
  if (from === null) return waited
  return Math.max(waited, from + REPLY_FRESH_MS[reply.origin])
}

/** Whether a waiting draft asks the operator for its link: they opened it more than MATCH_WINDOW_MS ago and it is still not found. */
export function asksForLink(reply: { status: ReplyStatus } & WaitingTimes, now: number): boolean {
  if (reply.status !== 'draft' || reply.openedAt === undefined) return false
  return now - reply.openedAt > MATCH_WINDOW_MS
}

/** The thread a reply answers, as the reply keeps it: what was said, by whom, where and with what reach. */
export interface ReplyThread {
  url: string
  /** The thread's title; null where the post has none, such as a comment. */
  title: string | null
  text: string
  /** When it was posted; null where nothing said. */
  postedAt: number | null
  /** Who wrote it; null where the platform does not say. */
  author: { handle: string; name: string } | null
  /** How far it reaches: its score on Reddit, its likes on a forum; null where nothing read it. */
  reach: number | null
  /** Where it was said: a subreddit or a forum's category; null where the platform does not say. */
  community: string | null
}

/** A thread the listener heard, as the account's platform reader returns it: a reader always says when and by whom. */
export interface HeardThread extends ReplyThread {
  postedAt: number
  author: { handle: string; name: string }
  origin: ReplyOrigin
  /** Where Google shows it, on a ranked thread. */
  google?: GooglePlace
  /** The platform's id of the post or comment the reply answers. */
  externalId: string
  /** The name or phrase of the sponsor's profile a search found it by (a competitor someone names, what people call what the sponsor does); absent when none did. */
  names?: string
}

/** What a thread's reach counts on each platform, as the open item names it. */
export const REACH_LABELS: Record<Platform, string> = {
  reddit: 'points',
  forum: 'likes',
  x: 'likes',
  linkedin: 'reactions',
}

/**
 * What becomes of a heard post: kept for the writer, or dropped unseen (too
 * old, already answered, the account's own, no customer in it), with why.
 */
export type HeardVerdict = { kind: 'keep' } | { kind: 'drop'; reason: string }

/** What the author of a heard post wants, as the classifier reads it. */
export const HEARD_INTENTS = ['question', 'recommendation', 'complaint', 'discussion', 'other'] as const
export type HeardIntent = (typeof HEARD_INTENTS)[number]

/**
 * The classifier's read of a heard post (docs/plan.md, slice 3; ADR 0007).
 * On a found thread, `relevant` says whether its author, or the people
 * reading it, has the problem the sponsor solves now: asking for a tool,
 * weighing one, stuck with a competitor. On a comment, someone spoke to
 * the account, so it says whether the post is about the niche at all. Then what its author wants, whether the account
 * has something worth saying back, how likely the author is to need the
 * sponsor (0 to 1) and how sure the classifier is (0 to 1), with its reason
 * in a few words.
 */
export interface HeardFit {
  relevant: boolean
  intent: HeardIntent
  replyWorthy: boolean
  score: number
  confidence: number
  reason: string
}

/**
 * The least the classifier scores a found thread for it to be kept: a draft
 * costs the operator's attention and a place in the day's budget, so a loose
 * fit gets none. What is said to the account (a comment) is answered
 * whatever it scores.
 */
export const REPLY_FIT_MIN = 0.6

/**
 * What the author of a found thread wants when they may become a customer
 * (ADR 0007): they ask, they ask for a tool, or they complain about the one
 * they have. A discussion or anything else is someone else's conversation.
 */
const CUSTOMER_INTENTS: readonly HeardIntent[] = ['question', 'recommendation', 'complaint']

/**
 * A post the rules keep stays kept only when the classifier finds it
 * relevant and worth an answer. A found thread also needs an author who
 * asks for something (CUSTOMER_INTENTS) and a fit of REPLY_FIT_MIN; otherwise
 * it is dropped unseen, with the classifier's reason. A found thread that
 * asks about the sponsor (`asksAboutSponsor`) is kept whatever the
 * classifier read: it is the likeliest customer, and the operator sees it
 * (ADR 0007).
 */
export function fitVerdict(fit: HeardFit, origin: ReplyOrigin, aboutSponsor: boolean): HeardVerdict {
  const found = foundByListener(origin)
  if (found && aboutSponsor) return { kind: 'keep' }
  if (!fit.relevant) return { kind: 'drop', reason: `${found ? 'no customer' : 'off topic'}: ${fit.reason}` }
  if (!fit.replyWorthy) return { kind: 'drop', reason: `nothing worth saying back: ${fit.reason}` }
  if (!found) return { kind: 'keep' }
  if (!CUSTOMER_INTENTS.includes(fit.intent)) return { kind: 'drop', reason: `asks for nothing (${fit.intent}): ${fit.reason}` }
  if (fit.score < REPLY_FIT_MIN) return { kind: 'drop', reason: `a loose fit: ${fit.reason}` }
  return { kind: 'keep' }
}

/** A thread the operator judged, as the classifier reads it next time: what was said, and whether its author was a customer. */
export interface ClassifierExample {
  text: string
  customer: boolean
}

/** One post of the discussion a reply joins, as its platform's reader reads it for the writer and the judge. */
export interface DiscussionPost {
  /** Who wrote it, by handle. */
  author: string
  text: string
  /** The thread's author accepted it as the answer, where the platform says so. */
  accepted: boolean
}

/**
 * How much of a thread's discussion a reply keeps of what the writer was
 * shown (the brief and the open item read it later): the first posts, each
 * cut, as the platform reader read them.
 */
export const DISCUSSION_KEPT = { posts: 15, chars: 1500 } as const

/** A discussion as a reply keeps it: its first DISCUSSION_KEPT.posts posts, each cut to DISCUSSION_KEPT.chars with an ellipsis. */
export function keptDiscussion(posts: readonly DiscussionPost[]): DiscussionPost[] {
  return posts.slice(0, DISCUSSION_KEPT.posts).map((post) => ({
    ...post,
    text: post.text.length > DISCUSSION_KEPT.chars ? `${post.text.slice(0, DISCUSSION_KEPT.chars - 1)}…` : post.text,
  }))
}

/**
 * The rules before the classifier reads a heard post: the account's own
 * posts, threads it answered or passed on, threads past their freshness
 * (REPLY_FRESH_MS), and found posts that offer or seek work
 * (`offersWork`) are dropped. Reach decides nothing: a
 * customer with a score of four is still a customer, and a stranger's thread that
 * names the sponsor is the likeliest customer of all (ADR 0007).
 */
export function heardVerdict(
  post: HeardThread,
  context: { accountHandle: string; answered: ReadonlySet<string>; now: number }
): HeardVerdict {
  if (sameHandle(post.author.handle, context.accountHandle)) return { kind: 'drop', reason: 'the account wrote it' }
  if (context.answered.has(post.externalId)) return { kind: 'drop', reason: 'already answered or passed on' }
  if (foundByListener(post.origin) && offersWork(post)) return { kind: 'drop', reason: OFFERS_WORK_REASON }
  // A ranked thread is heard as it is read, so its age says nothing (`freshFrom`).
  if (post.origin !== 'ranked' && context.now - post.postedAt > REPLY_FRESH_MS[post.origin])
    return { kind: 'drop', reason: 'too old to answer' }
  return { kind: 'keep' }
}

/** Why a found post that offers or seeks work is dropped. */
const OFFERS_WORK_REASON = 'offers or seeks work, not a tool'

/** What says a post offers its author's work or hires for it: a job, not a need for a tool (ADR 0008). */
const OFFERS_WORK = [
  /\[\s*(for hire|hiring|jobs?|freelance)\s*\]/i,
  /\bfor hire\b/i,
  /\b(we are|we're|i am|i'm) hiring\b/i,
  /\b(available|open) for (new )?(work|projects|freelance|clients|hire)\b/i,
  /\bhire me\b/i,
]

/** A community that holds job posts: a jobs board, a hiring or freelance category, a marketplace. */
const WORK_PLACE = /\b(hire|hiring|jobs?|freelanc\w*|gigs?|marketplace)\b/i

/** Whether a found post offers or seeks work rather than a tool: dropped before the classifier reads it. */
function offersWork(post: { title: string | null; text: string; community: string | null }): boolean {
  if (post.community !== null && WORK_PLACE.test(post.community)) return true
  const said = `${post.title ?? ''}\n${post.text}`
  return OFFERS_WORK.some((pattern) => pattern.test(said))
}

/** Whether two handles are one account's: case and a leading @ aside. */
export function sameHandle(a: string, b: string): boolean {
  return a.replace(/^@/, '').toLowerCase() === b.replace(/^@/, '').toLowerCase()
}

/** Whether a thread names the sponsor, in its title or its text: its author asks about it. */
export function asksAboutSponsor(thread: { title: string | null; text: string }, sponsorName: string): boolean {
  return namesSponsor(`${thread.title ?? ''}\n${thread.text}`, sponsorName)
}

/** Whether the text names the sponsor as a word, in any case ("acme", "Acme's"). */
export function namesSponsor(text: string, sponsorName: string): boolean {
  const name = sponsorName.trim().toLowerCase()
  if (name === '') return false
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^a-z0-9])${escaped}($|[^a-z0-9])`, 'i').test(text)
}

/**
 * The longest reply each platform takes, in characters. A draft is a full
 * reply the operator rewrites in their own words before posting, since many
 * subreddits and forums remove machine-written text (docs/plan.md, ground
 * rule 6).
 */
export const REPLY_LIMITS: Record<Platform, number> = {
  reddit: 10_000,
  forum: 32_000,
  x: X_POST_LIMIT,
  linkedin: 1_250,
}

/** A reply's length as its platform counts it: on X a link weighs what X counts it (`xLength`), elsewhere one per code point. */
export function replyLength(text: string, platform: Platform): number {
  return platform === 'x' ? xLength(text) : [...text].length
}

/**
 * Why a reply cannot go out on its platform as written: empty, or longer
 * than the platform takes. Empty when it can. The sponsor's rules are core
 * disclosure's.
 */
export function replyProblems(text: string, platform: Platform): string[] {
  const trimmed = text.trim()
  if (trimmed === '') return ['Write the reply.']
  const length = replyLength(trimmed, platform)
  const limit = REPLY_LIMITS[platform]
  if (length > limit) return [`A reply on ${PLATFORM_IN_WORDS[platform]} is at most ${limit} characters; this one is ${length}.`]
  return []
}

/** How many more reply drafts the budget allows today. */
export function repliesLeft(budget: number, draftedToday: number): number {
  return Math.max(0, budget - draftedToday)
}

/**
 * A rule about whom or what the account answers ("never reply to politics",
 * "only reply to people building agents", "don't answer anyone selling
 * courses"), as the operator writes it among the account's rules; the writer
 * reads it before every reply.
 */
const REPLY_RULE_SUBJECT =
  /^(never|don't|do not|dont|no|stop|only)\s+(?:reply|replies|replying|answer|answering)(?:\s+(?:to|under))?\s+(?:posts?\s+(?:about|on|from)\s+|anything\s+(?:about|on)\s+|anyone\s+|people\s+|someone\s+)?(.+?)[.!]*$/i

/** Words that say who or what in any rule, so they never decide whether a post is covered. */
const GENERIC_WORDS: ReadonlySet<string> = new Set([
  'about',
  'anyone',
  'anything',
  'folks',
  'people',
  'post',
  'posts',
  'someone',
  'that',
  'their',
  'them',
  'they',
  'those',
  'what',
  'which',
  'with',
  'who',
])

/**
 * What a reply rule covers, read word for word: "never" rules pass on a post
 * that holds one of the subject's words, "only" rules pass on a post that
 * holds none. A plural loses its "s", so "agents" covers "agent". Null when
 * the sentence is no reply rule. The mock writer reads rules this way; the
 * real writer reads them as sentences.
 */
export function replyRuleOf(rule: string): { kind: 'never' | 'only'; words: string[] } | null {
  const match = REPLY_RULE_SUBJECT.exec(rule.trim())
  if (!match?.[1] || !match[2]) return null
  const words = match[2]
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word.length >= 4 && !GENERIC_WORDS.has(word))
    .map((word) => (word.length > 4 && word.endsWith('s') ? word.slice(0, -1) : word))
  if (words.length === 0) return null
  return { kind: match[1].toLowerCase() === 'only' ? 'only' : 'never', words }
}

/** Whether a reply rule tells the account to pass on this post. */
export function replyRuleCovers(rule: string, postText: string): boolean {
  const read = replyRuleOf(rule)
  if (!read) return false
  const text = postText.toLowerCase()
  const holds = read.words.some((word) => text.includes(word))
  return read.kind === 'never' ? holds : !holds
}
