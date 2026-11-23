import { PLATFORM_IN_WORDS, X_POST_LIMIT, platformLength, type Platform } from './platforms'

/**
 * Replies: the listener finds threads with a customer in them on the
 * account's platform, the writer drafts a reply in the platform's shape or
 * passes on the thread within the account's daily reply budget, the judge
 * reads it, and the operator posts the reply by hand and says so, or, on
 * Reddit, presses Submit, which has the extension post it as approved
 * (ADR 0009). Stepradar never likes, votes or follows.
 */

/**
 * Where the thread a reply answers came from: a post that mentions the
 * account, a comment under one of its own items, a thread the listener
 * found by searching its platform, a thread the daily web search
 * found (ADR 0008), or a thread the operator pasted where no reader searches.
 */
export const REPLY_ORIGINS = ['mention', 'comment', 'search', 'web', 'pasted'] as const
export type ReplyOrigin = (typeof REPLY_ORIGINS)[number]

export const REPLY_ORIGIN_LABELS: Record<ReplyOrigin, string> = {
  mention: 'Mentioned the account',
  comment: 'Answered its item',
  search: 'Found by the listener',
  web: 'Found on the web',
  pasted: 'Picked by you',
}

/** Whether the listener found the thread itself, on its platform or on the web: nobody spoke to the account, and only a customer's thread is kept (ADR 0007). */
export function foundByListener(origin: ReplyOrigin): origin is FoundOrigin {
  return origin === 'search' || origin === 'web'
}

/**
 * Found: found on the web where no reader reads the whole thread (Reddit
 * without its API), waiting for the operator to paste it, since the writer
 * never drafts from a search engine's snippet (ADR 0008).
 * Heard: found, not written yet. Draft: written, waiting for the operator to
 * post it. Posted: the operator posted it and said so, or the match found
 * it; a posted reply is final. Skipped: the writer, a rule, the judge, the
 * sponsor filter or the operator passed on it, or the draft went stale.
 */
export const REPLY_STATUSES = ['unread', 'heard', 'draft', 'posted', 'skipped'] as const
export type ReplyStatus = (typeof REPLY_STATUSES)[number]

export const REPLY_STATUS_LABELS: Record<ReplyStatus, string> = {
  unread: 'Waits for your paste',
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
  stale: { from: ['unread', 'heard', 'draft'], to: 'skipped' },
  // The operator pasted a thread found on the web: the writer drafts from its whole text.
  pasted: { from: ['unread'], to: 'heard', refusal: (at) => `This thread is ${at}; only one that waits for your paste takes it.` },
  // The extension read a thread found on the web whole (ADR 0009): the writer drafts from it, as from a paste nobody asked for.
  read: { from: ['unread'], to: 'heard' },
  posted: { from: ['draft'], to: 'posted', refusal: (at) => `This reply is ${at}; only a reply waiting for you can be marked posted.` },
  skipped: { from: ['unread', 'draft'], to: 'skipped', refusal: (at) => `This reply is ${at}; only one waiting for you can be skipped.` },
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

const HOUR_MS = 3_600_000

/**
 * A found thread is rising when it is younger than RISING_AGE_MS and drew at
 * least RISING_COMMENTS_MIN comments, at RISING_COMMENTS_PER_HOUR an hour or
 * more: a reply now lands while people still read it, so the operator is
 * told at once. Its age counts at least RISING_AGE_FLOOR_MS, so a thread
 * heard a minute after it went up needs more than a handful of comments.
 */
export const RISING_AGE_MS = 2 * HOUR_MS
export const RISING_COMMENTS_MIN = 5
export const RISING_COMMENTS_PER_HOUR = 10
const RISING_AGE_FLOOR_MS = 10 * 60_000

/** A rising thread's read: its comments, how many minutes it took, and the rate the rule reads. */
export interface RisingRead {
  comments: number
  minutes: number
  perHour: number
}

/** The thread's read when it is rising, null when it is not. */
export function risingRead(thread: { postedAt: number; comments: number | null }, now: number): RisingRead | null {
  if (thread.comments === null || thread.comments < RISING_COMMENTS_MIN) return null
  const age = now - thread.postedAt
  if (age >= RISING_AGE_MS) return null
  const perHour = thread.comments / (Math.max(age, RISING_AGE_FLOOR_MS) / HOUR_MS)
  if (perHour < RISING_COMMENTS_PER_HOUR) return null
  return { comments: thread.comments, minutes: Math.max(1, Math.round(age / 60_000)), perHour }
}

/**
 * How old a thread may be to still get an answer: a found thread goes cold
 * within the day, a mention or a comment keeps two, and a thread the operator
 * pasted is answered however old it is, like one the web search found: it
 * ranks for what a customer types, so people still read it (ADR 0008).
 */
export const REPLY_FRESH_MS = {
  mention: 48 * HOUR_MS,
  comment: 48 * HOUR_MS,
  search: 12 * HOUR_MS,
  web: null,
  pasted: null,
} as const satisfies Record<ReplyOrigin, number | null>

/**
 * A forum topic is answered over days, not hours, and a quiet forum lists a
 * few a day, so a topic found there stays worth answering for three days
 * (ADR 0007): someone asking for a tool there still reads the answers.
 */
export const FORUM_SEARCH_FRESH_MS = 72 * HOUR_MS

/** How long a found thread stays worth answering on `platform`, which is also how far back the listener searches. */
export function searchFreshMs(platform: Platform): number {
  return platform === 'forum' ? FORUM_SEARCH_FRESH_MS : REPLY_FRESH_MS.search
}

/** Where a found thread came from: the listener's search on the platform, or the daily web search. */
export type FoundOrigin = Extract<ReplyOrigin, 'search' | 'web'>

/** How long the listener remembers a thread the web search found and the classifier dropped: it ranks for weeks. */
export const DROPPED_WEB_KEEP_MS = 30 * 24 * HOUR_MS

/**
 * How long the listener remembers a found thread the classifier dropped
 * (CONTEXT.md, "Dropped thread"), so it reads each one once: a thread its
 * search found for as long as the search still looks back to it, and a day
 * more, since a forum's search filters by the day; one the web search found
 * for DROPPED_WEB_KEEP_MS.
 */
export function droppedKeepMs(origin: FoundOrigin, platform: Platform): number {
  return origin === 'web' ? DROPPED_WEB_KEEP_MS : searchFreshMs(platform) + 24 * HOUR_MS
}

/** How long a thread from `origin` stays worth answering on `platform` (REPLY_FRESH_MS, `searchFreshMs`); null when it never goes cold. */
export function replyFreshMs(origin: ReplyOrigin, platform: Platform): number | null {
  return origin === 'search' ? searchFreshMs(platform) : REPLY_FRESH_MS[origin]
}

/**
 * Written first and outside the day's reply budget: what the operator asked
 * for, and an answer to a comment or a mention, a conversation the account
 * is already in.
 */
export function answersFirst(reply: { operatorAsked: boolean; origin: ReplyOrigin }): boolean {
  return reply.operatorAsked || reply.origin === 'comment' || reply.origin === 'mention'
}

/**
 * How much a waiting draft deserves the operator's next minute, from 0 to 1:
 * the classifier's score, which says how likely its author is to need the
 * sponsor, weighed by how much of the thread's freshness is left on its
 * platform (`replyFreshMs`). A pasted thread, which goes cold on nobody's
 * clock, keeps its whole score.
 */
export function draftRank(
  reply: { origin: ReplyOrigin; fit: HeardFit; thread: { postedAt: number | null } },
  platform: Platform,
  now: number
): number {
  const fresh = replyFreshMs(reply.origin, platform)
  if (fresh === null || reply.thread.postedAt === null) return reply.fit.score
  return reply.fit.score * Math.max(0, 1 - (now - reply.thread.postedAt) / fresh)
}

/** How long a thread found on the web waits for the operator's paste before it is let go. */
export const UNREAD_WAIT_MS = 72 * HOUR_MS

/** A draft nobody posted within a day answers a conversation that moved on, so it is skipped as stale. */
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
 * When a reply that waits goes stale. A thread found on the web waits
 * UNREAD_WAIT_MS for the operator's paste. Otherwise OPENED_DRAFT_STALE_MS
 * after the operator last opened it, else DRAFT_STALE_MS after it was written (or
 * heard when it was not written yet), or when its thread stops being worth
 * answering on `platform` (`replyFreshMs`), whichever comes later: a forum
 * topic found on its first day keeps its draft for its three days.
 */
export function staleAt(
  reply: WaitingTimes & { status: ReplyStatus; origin: ReplyOrigin; thread: { postedAt: number | null } },
  platform: Platform
): number {
  if (reply.status === 'unread') return reply.heardAt + UNREAD_WAIT_MS
  if (reply.openedAt !== undefined) return reply.openedAt + OPENED_DRAFT_STALE_MS
  const waited = (reply.writtenAt ?? reply.heardAt) + DRAFT_STALE_MS
  const fresh = replyFreshMs(reply.origin, platform)
  if (fresh === null || reply.thread.postedAt === null) return waited
  return Math.max(waited, reply.thread.postedAt + fresh)
}

/** Whether a waiting draft asks the operator for its link: they opened it more than MATCH_WINDOW_MS ago and it is still not found. */
export function asksForLink(reply: { status: ReplyStatus } & WaitingTimes, now: number): boolean {
  if (reply.status !== 'draft' || reply.openedAt === undefined) return false
  return now - reply.openedAt > MATCH_WINDOW_MS
}

/** The thread a reply answers, as the reply keeps it: what was said, by whom, where and with what reach. */
export interface ReplyThread {
  url: string
  /** A Reddit or Hacker News thread's title; null on X, where a post has none. */
  title: string | null
  text: string
  /** When it was posted; null on a pasted thread, whose link does not say. */
  postedAt: number | null
  /** Who wrote it; null where the platform or the pasted link does not say. */
  author: { handle: string; name: string } | null
  /**
   * How far it reaches: its author's followers on X, its score on Reddit, its
   * points on Hacker News; null where nothing read it (a pasted thread, a
   * Reddit mention).
   */
  reach: number | null
  /** Where it was said: a subreddit or Hacker News; null on X, which has none. */
  community: string | null
}

/** A thread the listener heard, as the account's platform reader returns it: a reader always says when and by whom. */
export interface HeardThread extends ReplyThread {
  postedAt: number
  author: { handle: string; name: string }
  origin: ReplyOrigin
  /** The platform's id of the post or comment the reply answers. */
  externalId: string
  /** The comments under it when heard, where the search says; null for a mention, a comment or a paste. */
  comments: number | null
  /** The name or phrase of the sponsor's profile a search found it by (a competitor someone names, what people call what the sponsor does); absent when none did. */
  names?: string
}

/** What a thread's reach counts on each platform, as the replies page names it. */
export const REACH_LABELS: Record<Platform, string> = {
  reddit: 'points',
  hackernews: 'points',
  x: 'followers',
  linkedin: 'followers',
  forum: 'likes',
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
 * weighing one, stuck with a competitor. On a comment, a mention or a
 * pasted thread, someone spoke to the account, so it says whether the post
 * is about the niche at all. Then what its author wants, whether the account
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
 * fit gets none. What is said to the account (a comment, a mention, a pasted
 * thread) is answered whatever it scores.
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

/**
 * A thread the web search found, judged from its title and the engine's
 * snippet: dropped when it offers or seeks work, else kept as a found thread
 * is (`fitVerdict`). The listener keeps by it, and the community finder counts by it.
 */
export function snippetVerdict(
  thread: { title: string | null; text: string; community: string | null },
  fit: HeardFit,
  sponsorName: string
): HeardVerdict {
  if (offersWork(thread)) return { kind: 'drop', reason: OFFERS_WORK_REASON }
  return fitVerdict(fit, 'web', asksAboutSponsor(thread, sponsorName))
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
 * The rules before the classifier reads a heard post: the account's own
 * posts, threads it answered or passed on, threads past their freshness
 * on the platform (`replyFreshMs`), and found posts that offer or seek work
 * (`offersWork`) are dropped. Reach decides nothing: a
 * customer with forty followers is still a customer, and a stranger's thread that
 * names the sponsor is the likeliest customer of all (ADR 0007).
 */
export function heardVerdict(
  post: HeardThread,
  context: { platform: Platform; accountHandle: string; answered: ReadonlySet<string>; now: number }
): HeardVerdict {
  if (sameHandle(post.author.handle, context.accountHandle)) return { kind: 'drop', reason: 'the account wrote it' }
  if (context.answered.has(post.externalId)) return { kind: 'drop', reason: 'already answered or passed on' }
  if (foundByListener(post.origin) && offersWork(post)) return { kind: 'drop', reason: OFFERS_WORK_REASON }
  const fresh = replyFreshMs(post.origin, context.platform)
  if (fresh !== null && context.now - post.postedAt > fresh) return { kind: 'drop', reason: 'too old to answer' }
  return { kind: 'keep' }
}

/** Why a found post that offers or seeks work is dropped, by the rules and from a snippet alike. */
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
export function offersWork(post: { title: string | null; text: string; community: string | null }): boolean {
  if (post.community !== null && WORK_PLACE.test(post.community)) return true
  const said = `${post.title ?? ''}\n${post.text}`
  return OFFERS_WORK.some((pattern) => pattern.test(said))
}

/** A found thread kept at this score or more is pushed at once when its author asks for a tool (`customerAsk`, ADR 0008). */
export const CUSTOMER_PUSH_MIN = 0.85

/**
 * Why a kept found thread is worth the operator's attention now: it names
 * the sponsor or one of its competitors, or asks for a recommendation, at
 * CUSTOMER_PUSH_MIN or more; null when it does not.
 */
export function customerAsk(
  thread: { title: string | null; text: string },
  fit: HeardFit,
  sponsor: { name: string; competitors: readonly string[] }
): string | null {
  if (fit.score < CUSTOMER_PUSH_MIN) return null
  if (asksAboutSponsor(thread, sponsor.name)) return `asks about ${sponsor.name}`
  const competitor = sponsor.competitors.find((name) => asksAboutSponsor(thread, name))
  if (competitor !== undefined) return `names ${competitor}`
  if (fit.intent === 'recommendation') return 'asks for a recommendation'
  return null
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

const LINK = /https?:\/\/|www\./i

/**
 * What a reply draft is on each platform (docs/plan.md, ground rule 6): ready
 * to post on X and LinkedIn; on Reddit and on a forum a full reply the
 * operator rewrites in their own words, since many subreddits and forums
 * remove machine-written text; on
 * Hacker News talking points and facts to cite, since its moderators remove
 * generated comments and the operator writes the comment.
 */
export const DRAFT_SHAPES = ['text', 'rewrite', 'points'] as const
export type DraftShape = (typeof DRAFT_SHAPES)[number]

export const PLATFORM_DRAFT_SHAPES: Record<Platform, DraftShape> = {
  reddit: 'rewrite',
  hackernews: 'points',
  x: 'text',
  linkedin: 'text',
  forum: 'rewrite',
}

/** At most this many talking points in a Hacker News draft, one per line beginning "- ". */
export const TALKING_POINTS_MAX = 3

/** Rule 6 beyond the length: a Hacker News draft is at most TALKING_POINTS_MAX talking points, one per line beginning "- ". */
export function pointsProblems(text: string): string[] {
  const points = text.split('\n').filter((line) => line.trim().startsWith('- '))
  if (points.length === 0) return ['Write the talking points, one per line beginning "- ".']
  if (points.length > TALKING_POINTS_MAX) return [`At most ${TALKING_POINTS_MAX} talking points; this draft has ${points.length}.`]
  return []
}

/** The longest reply each platform takes, counted the way it counts: X weighs links and wide characters (shared `xLength`). */
export const REPLY_LIMITS: Record<Platform, number> = {
  reddit: 10_000,
  hackernews: 4_000,
  x: X_POST_LIMIT,
  linkedin: 1_250,
  forum: 32_000,
}

/**
 * Why a reply cannot go out on its platform as written: empty, longer than
 * the platform takes, or a link on X, where a reply that links reads as spam
 * and is ranked down. Empty when it can. The sponsor's rules are core
 * disclosure's.
 */
export function replyProblems(text: string, platform: Platform): string[] {
  const problems: string[] = []
  const trimmed = text.trim()
  if (trimmed === '') return ['Write the reply.']
  const length = platformLength(trimmed, platform)
  const limit = REPLY_LIMITS[platform]
  if (length > limit) problems.push(`A reply on ${PLATFORM_IN_WORDS[platform]} is at most ${limit} characters; this one is ${length}.`)
  if (platform === 'x' && LINK.test(trimmed)) problems.push('Leave links out of a reply on X.')
  return problems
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
