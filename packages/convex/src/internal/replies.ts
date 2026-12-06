import { v } from 'convex/values'
import {
  answersFirst,
  asksAboutSponsor,
  draftRank,
  fitVerdict,
  foundByListener,
  type ClassifierExample,
  namesSponsor,
  profileSearchTerms,
  repliesLeft,
  replyProblems,
  REPLY_FRESH_MS,
  placeOf,
  placeLabel,
  type DiscussionPost,
  type HeardFit,
  type HeardThread,
  type ListenPlace,
  type ThreadComment,
  writingTells,
  keptDiscussion,
  sameCommunity,
} from '@stepradar/shared'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery, type ActionCtx, type QueryCtx } from '../_generated/server'
import { listens, replyBudget } from '../core/budget'
import {
  REPLY_WRITES_PER_RUN,
  repliesDraftedToday,
  storeHeard,
  storeWritten,
  type HeardOutcome,
  type WrittenReply,
  ruledHeard,
  threadHasReply,
  classifierExamples,
  goneReason,
} from '../core/replies'
import { communityOf, disclosureOf, replyBriefOf, writerInputsOf, type WriterInputs } from '../core/writing'
import { workspaceOf } from '../core/workspace'
import { enqueueJob } from '../jobs/queue'
import { providersMode } from '../lib/env'
import {
  discussionPostValidator,
  droppedReadValidator,
  heardFitValidator,
  heardThreadValidator,
  stuckWithValidator,
  writtenReplyValidator,
} from '../lib/validators'
import { droppedIds, droppedOf, replyFromDropped, storeDropped, type DroppedRead } from '../core/dropped'
import { countHeard } from '../core/listenCounts'
import { storeSwitchers } from '../core/switchers'
import {
  cannotRead,
  forumAt,
  platformReader,
  readsForumAgain,
  type FoundThread,
  type PlatformReader,
  type SearchQuery,
} from '../providers/platforms'
import { searchTermGroups } from '../providers/platforms/found'
import { llmProvider, type ReplyBrief, type ReplyDraft } from '../providers/llm'
import type { LlmProvider } from '../providers/llm/types'
import { classifierProvider, classifyBriefOf } from '../providers/classifier'
import { refusal } from '../lib/errors'
import { communitiesOf, mixSweep, searchedCommunities } from '../core/communities'
import { disclosureProblems, type DisclosureContext } from '../core/disclosure'
import { readCommunityRules, type UnreadCommunity } from './communities'
import { draftChecked } from './drafting'
import { LISTEN_SEARCH_LIMIT } from '../core/listening'
import { asksDeadline, repliesPerWrite, timeToBrief } from '../core/model'
import { draftAskOf, makeBrief } from './brief'

/**
 * Replies: the listener's sweep (the researcher), and the writer's replies,
 * each read by the judge. The rules are in core/replies.ts.
 */

/** A found thread as the listener hears it: found by search, with the first name of the sponsor's profile that found it. */
function heardOf(thread: FoundThread, profile: string[]): HeardThread {
  const { topics, ...heard } = thread
  const names = topics.find((topic) => profile.includes(topic))
  return { ...heard, origin: 'search', ...(names === undefined ? {} : { names }) }
}

/** The communities the account's search keeps to (core/communities.ts `searchedCommunities`). */
export const searchedCommunitiesOf = internalQuery({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<string[]> => searchedCommunities(await communitiesOf(ctx, args.accountId)),
})

/** A sweep's search: everywhere, and where the account has communities of its own, there too, mixed (core/communities.ts `mixSweep`). */
async function sweepSearch(
  search: NonNullable<PlatformReader['search']>,
  query: Omit<SearchQuery, 'communities' | 'limit'>,
  own: string[]
): Promise<FoundThread[]> {
  const limit = LISTEN_SEARCH_LIMIT
  if (own.length === 0) return search({ ...query, communities: null, limit })
  const [inOwn, everywhere] = await Promise.all([
    search({ ...query, communities: own, limit }),
    search({ ...query, communities: null, limit }),
  ])
  return mixSweep(inOwn, everywhere, limit)
}

/**
 * What one pass of the listener's path did: the rows it kept or passed on,
 * the communities whose rules it could not read, how many threads the
 * classifier read and how many of them it dropped; the dropped threads
 * themselves, with why, are on the account page (core/dropped.ts).
 */
export type HeardResult = HeardOutcome & { rulesUnread: UnreadCommunity[]; read: number; dropped: number; switchers: number }

/**
 * The account as its sweep reads it: a forum on other software is looked at
 * again (providers/platforms `readsForumAgain`), and kept as the software
 * found when a reader reads it now; null while it is still none a reader
 * reads.
 */
async function forumReadAgain(ctx: ActionCtx, account: Doc<'accounts'>): Promise<Doc<'accounts'> | null> {
  if (account.forum === undefined || !readsForumAgain(account)) return account
  const forum = await forumAt(account.forum.origin)
  if (forum.software === 'other') return null
  await ctx.runMutation(internal.internal.data.setForum, { accountId: account._id, forum })
  return { ...account, forum }
}

/** The listener's sweep: what is new where the account takes part and what is said in the words of the sponsor's profile, kept where it is worth answering. Comments come through the comment poll (internal/comments.ts). */
export const listen = internalAction({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<HeardResult | { skipped: string }> => {
    const asksBy = asksDeadline(Date.now())
    const accountId = args.accountId
    const { account: stored, workspace } = await ctx.runQuery(internal.internal.data.getAccount, { accountId })
    if (!listens(stored)) return { skipped: 'replies are off' }
    const account = await forumReadAgain(ctx, stored)
    if (account === null) return { skipped: `${placeLabel(placeOf(stored))} runs forum software Stepradar cannot read yet` }
    const reader = platformReader(placeOf(account))
    const search = reader.search
    if (!search) throw refusal(cannotRead(placeOf(account), 'search'))
    const own = await ctx.runQuery(internal.internal.replies.searchedCommunitiesOf, { accountId })
    // The threads dropped before are not read again (core/dropped.ts): a reader that reads a found thread whole skips them first.
    const known = new Set(await ctx.runQuery(internal.internal.replies.droppedKnown, { accountId }))
    // A found thread is fresh for less long than a comment, so the search looks only that far back: older ones would crowd out what can be answered.
    const query = { since: Date.now() - REPLY_FRESH_MS.search, sponsorName: workspace.sponsorName, niche: account.niche, known }
    // What is new where the account takes part (a forum's new topics; a reader that searches by words asks nothing here),
    // then the sponsor's own name and what its profile adds: a thread that asks about the sponsor, names a competitor or
    // says a search term (ADR 0007). Only the profile's names are said to the writer.
    const profile = profileSearchTerms(workspace.sponsorProfile)
    const named = [...new Set([workspace.sponsorName, ...profile])]
    const found = await searchTermGroups(named, (group) => sweepSearch(search, { ...query, ...group }, own))
    return judgeAndStore(
      ctx,
      { account, workspace, reader },
      found.filter((thread) => !known.has(thread.externalId)).map((thread) => heardOf(thread, profile)),
      asksBy
    )
  },
})

/**
 * What was heard, judged and kept, for the listener's sweep and the comment
 * poll alike: the rules first (`ruledIn`), the classifier on what they keep,
 * then the rules of each community met. A thread in a community whose rules
 * cannot be read stays out until a later pass reads them (docs/plan.md,
 * ground rule 3). Storing queues the writer. Its asks of the session end by
 * `asksBy`, its action's deadline (core/model.ts `asksDeadline`).
 */
export async function judgeAndStore(
  ctx: ActionCtx,
  source: { account: Doc<'accounts'>; workspace: Doc<'workspaces'>; reader: PlatformReader },
  heard: HeardThread[],
  asksBy: number,
  beside: ReadBeside = {}
): Promise<HeardResult> {
  const { account, workspace, reader } = source
  // The classifier reads only what the rules keep, so no read is spent on a post they would drop anyway.
  const posts: HeardThread[] = await ctx.runQuery(internal.internal.replies.ruledIn, { accountId: account._id, posts: heard })
  const examples: ClassifierExample[] = await ctx.runQuery(internal.internal.replies.examplesOf, { accountId: account._id })
  const discussionOf = (post: HeardThread) => beside.discussion?.get(post.externalId) ?? []
  const reads = await classifierProvider(ctx, asksBy).classify(
    // A thread's title is half of what it asks, so the classifier reads both, and the comments under it where they were read.
    classifyBriefOf(
      account,
      workspace,
      posts.map((post) => ({
        origin: post.origin,
        text: post.title === null ? post.text : `${post.title}\n\n${post.text}`,
        ...(discussionOf(post).length === 0 ? {} : { comments: discussionOf(post).map(({ author, text }) => ({ author, text })) }),
      })),
      examples
    )
  )
  const judged = posts.map((post, index) => {
    const read = reads[index]
    if (read === undefined) throw new Error(`the classifier read ${reads.length} of ${posts.length} heard posts`)
    return {
      post,
      fit: read.fit,
      stuck: read.stuck,
      verdict: fitVerdict(read.fit, post.origin, asksAboutSponsor(post, workspace.sponsorName)),
    }
  })
  // Someone found stuck with a competitor is kept for the operator to write to, answered or not (ADR 0007); never on a
  // ranked thread, whose author may have asked years ago (ADR 0018).
  const switchers: number = await ctx.runMutation(internal.internal.replies.storeSwitchersMutation, {
    accountId: account._id,
    found: judged.flatMap(({ post, stuck }) => {
      if (post.origin !== 'search' || stuck === null) return []
      return [{ post: stuck.by === 'author' ? post : commenterPost(post, discussionOf(post)[stuck.comment]), stuckWith: stuck.stuckWith }]
    }),
    mock: providersMode() === 'mock',
  })
  // Rules first: storing what was heard queues the writer, which reads them.
  const met = judged
    .filter(({ verdict }) => verdict.kind !== 'drop')
    .flatMap(({ post }) => (post.community === null ? [] : [post.community]))
  const { unread } = await readCommunityRules(ctx, { account, reader }, met, asksBy)
  const heldBack = ({ post }: { post: HeardThread }) =>
    unread.some((community) => post.community !== null && sameCommunity(community.name, post.community))
  const kept = judged
    .filter((judgedPost) => !heldBack(judgedPost))
    .map(({ post, fit }) => ({ post, fit, ...readDiscussionOf(beside, post) }))
  // A ranked thread is read once, so one held back is forgotten for a later pass to read again (core/rankedThreads.ts).
  const rankedHeldBack = judged.filter(
    (judgedPost) => judgedPost.post.origin === 'ranked' && judgedPost.verdict.kind !== 'drop' && heldBack(judgedPost)
  )
  if (rankedHeldBack.length > 0)
    await ctx.runMutation(internal.internal.rankedThreads.forget, { externalIds: rankedHeldBack.map(({ post }) => post.externalId) })
  // Only a found thread the classifier dropped is remembered: one held back by unread rules or by the sweep's limit, a
  // comment is read again next time.
  const dropped = judged.flatMap(({ post, fit, verdict }) =>
    verdict.kind === 'drop' ? droppedReadOf(post, fit, verdict.reason, readDiscussionOf(beside, post)) : []
  )
  const outcome: HeardOutcome = await ctx.runMutation(internal.internal.replies.storeHeardMutation, {
    accountId: account._id,
    heard: kept,
    dropped,
    searched: [...(beside.queryOf ?? [])].map(([externalId, query]) => ({ externalId, query })),
    mock: providersMode() === 'mock',
  })
  return { ...outcome, rulesUnread: unread, read: posts.length, dropped: dropped.length, switchers }
}

/**
 * What a pass read beside its threads, by each thread's id: the first
 * comments under it, which the classifier reads with it, and the query of
 * Reddit's search that found it, which its count is kept under
 * (core/listenCounts.ts).
 */
export interface ReadBeside {
  discussion?: ReadonlyMap<string, ThreadComment[]>
  queryOf?: ReadonlyMap<string, string>
}

/**
 * The comments read under a thread, as its reply keeps them for the writer
 * and the brief (shared `DiscussionPost`): none where the pass read none, so
 * the writer is told they were not read rather than that nobody answered.
 */
function readDiscussionOf(beside: ReadBeside, post: HeardThread): { discussion?: DiscussionPost[] } {
  const comments = beside.discussion?.get(post.externalId)
  if (comments === undefined) return {}
  return { discussion: keptDiscussion(comments.map(({ author, text }) => ({ author, text, accepted: false }))) }
}

/**
 * A commenter stuck with a competitor, as a switcher keeps them: their own
 * comment, by them, under the thread's title, so the inbox quotes their words
 * and links to their comment.
 */
function commenterPost(post: HeardThread, comment: ThreadComment | undefined): HeardThread {
  if (comment === undefined) throw new Error(`the classifier named a comment ${post.externalId} does not have`)
  return {
    ...post,
    externalId: comment.externalId,
    url: comment.url,
    text: comment.text,
    author: { handle: comment.author, name: comment.author },
  }
}

/**
 * A thread the classifier dropped, as core/dropped.ts keeps it, read whole
 * since a reader heard it; none for a comment, which is read again, nor for
 * a ranked thread, which core/rankedThreads.ts remembers for good.
 */
function droppedReadOf(post: HeardThread, fit: HeardFit, reason: string, read: { discussion?: DiscussionPost[] }): DroppedRead[] {
  const { origin, externalId, names, google: _google, ...thread } = post
  if (origin !== 'search') return []
  return [{ externalId, thread, ...(names === undefined ? {} : { names }), fit, reason, ...read }]
}

/** A dropped thread the operator wants a reply to (core/dropped.ts `droppedOf`). */
export const droppedRow = internalQuery({
  args: { droppedId: v.id('droppedThreads') },
  handler: async (ctx, args): Promise<Doc<'droppedThreads'>> => droppedOf(ctx, args.droppedId),
})

export const replyFromDroppedMutation = internalMutation({
  args: { droppedId: v.id('droppedThreads') },
  handler: async (ctx, args): Promise<Id<'replies'>> => replyFromDropped(ctx, args.droppedId, Date.now()),
})

/** The ids of the found threads the account dropped and still remembers (core/dropped.ts). */
export const droppedKnown = internalQuery({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<string[]> => [...(await droppedIds(ctx, args.accountId, Date.now()))],
})

/** Keeps the people a pass found stuck with a competitor, each thread once; how many were new. */
export const storeSwitchersMutation = internalMutation({
  args: {
    accountId: v.id('accounts'),
    found: v.array(v.object({ post: heardThreadValidator, stuckWith: stuckWithValidator })),
    mock: v.boolean(),
  },
  handler: async (ctx, args): Promise<number> => storeSwitchers(ctx, args.accountId, args.found, { now: Date.now(), mock: args.mock }),
})

/** The account's found threads the operator judged, for the classifier to follow (core/replies.ts `classifierExamples`). */
export const examplesOf = internalQuery({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<ClassifierExample[]> => classifierExamples(ctx, args.accountId),
})

/** The heard posts the rules keep or pass on with a reason; what they drop unseen is left out. */
export const ruledIn = internalQuery({
  args: { accountId: v.id('accounts'), posts: v.array(heardThreadValidator) },
  handler: async (ctx, args): Promise<HeardThread[]> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    const ruled = await ruledHeard(ctx, account, args.posts, Date.now())
    return ruled.filter(({ verdict }) => verdict.kind !== 'drop').map(({ post }) => post)
  },
})

/** Keeps what the listener heard and, when anything is worth answering, queues the writer. */
export const storeHeardMutation = internalMutation({
  args: {
    accountId: v.id('accounts'),
    heard: v.array(
      v.object({ post: heardThreadValidator, fit: heardFitValidator, discussion: v.optional(v.array(discussionPostValidator)) })
    ),
    dropped: v.array(droppedReadValidator),
    // The threads Reddit's search found, by the query that found them; the others are counted under their community.
    searched: v.optional(v.array(v.object({ externalId: v.string(), query: v.string() }))),
    mock: v.boolean(),
  },
  handler: async (ctx, args): Promise<HeardOutcome> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    const now = Date.now()
    const outcome = await storeHeard(ctx, account, { heard: args.heard, now, mock: args.mock })
    // In the same mutation as what was kept, so a pass that fails remembers nothing it did not store.
    await storeDropped(ctx, account, args.dropped, { now, mock: args.mock })
    await countHeard(ctx, account._id, await decidedOf(ctx, account, args), now)
    if (outcome.kept > 0) await enqueueJob(ctx, { kind: 'write_replies', accountId: account._id })
    return outcome
  },
})

/**
 * Where each found thread a pass decided was found, and whether it was kept:
 * a reply now answers it, or the classifier dropped it. One kept by the
 * classifier but past the sweep's limit has no reply yet, so it waits to be
 * counted when a later pass reads it again.
 */
async function decidedOf(
  ctx: QueryCtx,
  account: Doc<'accounts'>,
  args: { heard: { post: HeardThread }[]; dropped: DroppedRead[]; searched?: { externalId: string; query: string }[] }
): Promise<{ place: ListenPlace; kept: boolean }[]> {
  const placeOfThread = (externalId: string, community: string | null): ListenPlace | null => {
    const query = args.searched?.find((found) => found.externalId === externalId)?.query
    if (query !== undefined) return { kind: 'search', query }
    return community === null ? null : { kind: 'community', name: community }
  }
  const decided: { place: ListenPlace; kept: boolean }[] = []
  for (const { post } of args.heard) {
    const place = placeOfThread(post.externalId, post.community)
    // A ranked thread was found on Google, not where the account listens, so it counts for no place of its own.
    if (post.origin !== 'search' || place === null) continue
    if (await threadHasReply(ctx, account, post.externalId)) decided.push({ place, kept: true })
  }
  for (const read of args.dropped) {
    const place = placeOfThread(read.externalId, read.thread.community)
    if (place !== null) decided.push({ place, kept: false })
  }
  return decided
}

/**
 * What the writer reads for one run (core/writing.ts), and the heard threads
 * to write, at most REPLY_WRITES_PER_RUN: the ones the operator asked for (a
 * dropped thread, or one asked for again) and the answers to comments first
 * and outside the budget (shared `answersFirst`), then the others by rank
 * (shared `draftRank`), within what is left of today's reply budget. The rest
 * wait for tomorrow's budget, or go stale. `more`: more threads that come
 * first wait than this run writes, so the writer queues another run.
 */
interface WritingContext extends WriterInputs {
  heard: Doc<'replies'>[]
  more: boolean
}

export const writingContext = internalQuery({
  args: { accountId: v.id('accounts') },
  handler: async (ctx, args): Promise<WritingContext> => {
    const account = await ctx.db.get(args.accountId)
    if (!account) throw new Error(`account ${args.accountId} not found`)
    const workspace = await workspaceOf(ctx, account)
    const left = repliesLeft(replyBudget(account), await repliesDraftedToday(ctx, account, Date.now()))
    const waiting = (
      await ctx.db
        .query('replies')
        .withIndex('by_account_status', (q) => q.eq('accountId', account._id).eq('status', 'heard'))
        .collect()
    ).sort((a, b) => a.heardAt - b.heardAt)
    const first = waiting.filter(answersFirst)
    // The budget goes to the threads that deserve it most (shared `draftRank`), not to the ones heard first.
    const now = Date.now()
    // A found thread heard before the fit floor was set, or under a lower one, gets no draft either (shared REPLY_FIT_MIN); it goes stale.
    const rest = waiting
      .filter(
        (reply) =>
          !answersFirst(reply) && fitVerdict(reply.fit, reply.origin, asksAboutSponsor(reply.thread, workspace.sponsorName)).kind === 'keep'
      )
      .sort((a, b) => draftRank(b, now) - draftRank(a, now))
    const heard = [
      ...first.slice(0, REPLY_WRITES_PER_RUN),
      ...rest.slice(0, Math.min(Math.max(0, REPLY_WRITES_PER_RUN - first.length), left)),
    ]
    return { ...(await writerInputsOf(ctx, account)), heard, more: first.length > REPLY_WRITES_PER_RUN }
  },
})

/**
 * The writer answers every heard thread of the account, or passes on it. A
 * draft that breaks its platform's rules or a ground rule (core/disclosure.ts)
 * is written once more with the problems named; a second miss passes on the
 * thread with the reason, so the operator sees it rather than a thread that
 * waits forever. One writer runs for an account at a time (jobs/queue.ts), so
 * as it ends it queues the next run itself when anything still waits.
 */
export const writeReplies = internalAction({
  // The job it runs as; absent when it is run by hand.
  args: { accountId: v.id('accounts'), jobId: v.optional(v.id('jobs')) },
  handler: async (ctx, args): Promise<{ drafts: number; skipped: number; briefed: number }> => {
    const since = Date.now()
    const asksBy = asksDeadline(since)
    const llm = llmProvider(ctx, asksBy)
    const accountId = args.accountId
    const context = await ctx.runQuery(internal.internal.replies.writingContext, { accountId })
    const { account } = context
    const readDiscussion = platformReader(placeOf(account)).discussion
    const outcome = { drafts: 0, skipped: 0, briefed: 0 }
    // On the session, one reply a run, so its asks fit in the action's time (core/model.ts `repliesPerWrite`).
    const heard = context.heard.slice(0, repliesPerWrite(providersMode(), context.heard.length))
    // The week grows with each draft this run writes, so a run of drafts cannot pass the dial together.
    let week = context.week
    for (const reply of heard) {
      const community = communityOf(context, reply)
      const disclosure = disclosureOf(context, reply, community, week)
      // Read just before writing where the reader can, so the reply repeats nothing said since the thread was heard;
      // else what was read with the thread (a Reddit post's comments), or nothing.
      const discussion = readDiscussion ? await readDiscussion(reply.inReplyTo) : (reply.discussion ?? 'unread')
      const shown = discussion === null || discussion === 'unread' ? null : keptDiscussion(discussion)
      const written: WrittenReply =
        discussion === null
          ? { kind: 'skip', reason: goneReason(placeOf(account)) }
          : await writeOne(
              llm,
              replyBriefOf(context, reply, community, disclosure, discussion === 'unread' ? null : discussion),
              disclosure
            )
      const status = await ctx.runMutation(internal.internal.replies.storeWrittenMutation, {
        replyId: reply._id,
        written,
        ...(shown === null ? {} : { discussion: shown }),
      })
      if (status === 'draft') outcome.drafts += 1
      else if (status === 'skipped') outcome.skipped += 1
      // A draft to a found thread is briefed as it is written, while the run has the time; else the operator asks for it.
      if (status === 'draft' && written.kind === 'reply' && foundByListener(reply.origin) && timeToBrief(Date.now(), asksBy)) {
        await ctx.runMutation(internal.internal.brief.start, { replyId: reply._id })
        const asked = draftAskOf(context, reply, { draft: written.text, discussion: shown, week })
        if ((await makeBrief(ctx, llm, reply._id, asked)) === 'kept') outcome.briefed += 1
      }
      // Every draft is in the dial's week once written, but one on a ranked thread (core `writerInputsOf`); one naming the
      // sponsor unasked counts as named too.
      if (status === 'draft' && written.kind === 'reply' && reply.origin !== 'ranked') {
        const namedUnasked = namesSponsor(written.text, context.sponsorName) && !disclosure.threadNamesSponsor
        week = { posted: week.posted + 1, named: week.named + (namedUnasked ? 1 : 0) }
      }
    }
    const more = context.more || heard.length < context.heard.length
    await ctx.runMutation(internal.internal.replies.writeAgain, { accountId, jobId: args.jobId, more, since })
    return outcome
  },
})

/**
 * Another writer run as one ends: for what came first and did not fit in it
 * (`more`), or for a thread heard `since` it started, whose own enqueue found
 * it at work.
 */
export const writeAgain = internalMutation({
  args: { accountId: v.id('accounts'), jobId: v.optional(v.id('jobs')), more: v.boolean(), since: v.number() },
  handler: async (ctx, args) => {
    const heardSince = async () =>
      (
        await ctx.db
          .query('replies')
          .withIndex('by_account_status', (q) => q.eq('accountId', args.accountId).eq('status', 'heard'))
          .collect()
      ).some((reply) => reply.heardAt >= args.since)
    if (!args.more && !(await heardSince())) return
    await enqueueJob(ctx, { kind: 'write_replies', accountId: args.accountId, followUpOf: args.jobId })
  },
})

/**
 * One reply, written and judged: a draft that keeps the rules is read by
 * the judge against its thread (providers/llm `judgeReply`), and one the
 * judge finds not worth posting goes back to the writer once with the
 * judge's fix. A second miss passes on the thread with the judge's reason,
 * since a weak reply costs the operator's name more than a missed thread;
 * a reply the operator asked for is kept, with the judge's doubt said.
 */
async function writeOne(llm: LlmProvider, brief: ReplyBrief, disclosure: DisclosureContext): Promise<WrittenReply> {
  const first = await judged(llm, brief, disclosure)
  if (first.kind === 'done') return first.written
  const second = await judged(llm, { ...brief, problems: [first.fix] }, disclosure)
  if (second.kind === 'done') return second.written
  if (brief.operatorAsked) return { kind: 'reply', text: second.text, note: `The judge still doubts it: ${second.fix}` }
  return { kind: 'skip', reason: `The judge found it not worth posting: ${second.fix}` }
}

/** A draft that keeps the rules (internal/drafting.ts), then the judge's read of it: done, or weak with what to fix. */
async function judged(
  llm: LlmProvider,
  brief: ReplyBrief,
  disclosure: DisclosureContext
): Promise<{ kind: 'done'; written: WrittenReply } | { kind: 'weak'; text: string; fix: string }> {
  const { draft, problems } = await draftChecked((asked) => llm.writeReply(asked), brief, {
    problemsOf: (written: ReplyDraft) =>
      written.kind === 'skip' ? [] : [...replyProblems(written.text, brief.platform), ...disclosureProblems(written.text, disclosure)],
    tellsOf: (written: ReplyDraft) => (written.kind === 'skip' ? [] : writingTells(written.text, [brief.affiliationLine])),
  })
  if (problems.length > 0)
    return { kind: 'done', written: { kind: 'skip', reason: `The writer missed the rules twice: ${problems.join(' ')}` } }
  if (draft.kind === 'skip') return { kind: 'done', written: draft }
  const judgment = await llm.judgeReply({ account: brief.account, thread: brief.thread, discussion: brief.discussion, draft: draft.text })
  if (judgment.passes) return { kind: 'done', written: { kind: 'reply', text: draft.text, note: judgment.note } }
  return { kind: 'weak', text: draft.text, fix: judgment.fix }
}

/** Keeps what the writer made of a heard thread, and the discussion it was shown, which the brief reads too. */
export const storeWrittenMutation = internalMutation({
  args: { replyId: v.id('replies'), written: writtenReplyValidator, discussion: v.optional(v.array(discussionPostValidator)) },
  handler: async (ctx, args) => {
    if (args.discussion !== undefined) await ctx.db.patch(args.replyId, { discussion: args.discussion })
    return storeWritten(ctx, args.replyId, args.written, Date.now())
  },
})
