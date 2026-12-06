import { REPLIES_PER_DAY_DEFAULT, type Forum, type HeardFit, DAY_MS } from '@stepradar/shared'
import type { Doc, Id, TableNames } from '../_generated/dataModel'
import { v } from 'convex/values'
import { internalMutation, type MutationCtx } from '../_generated/server'
import { addMemory } from '../core/memory'
import { storeCommunityRules } from '../core/communities'
import { enqueueJob } from '../jobs/queue'
import { refusal } from '../lib/errors'
import { SEEDED_BRIEF, SEEDED_COMMUNITY_SWITCHER, SEEDED_REPLIES, SEEDED_SWITCHER, SPONSOR_PROFILE, type SeededReply } from './seedData'

/**
 * The demo workspace: two Reddit accounts and Ada's account on the n8n
 * Community forum, with the two categories she takes part in. Ada's replies wait by
 * where they stand (drafts for the operator, posted, passed on), a comment under one
 * she posted waits with its drafted answer, and her rules and facts are on
 * her page. On the forum, someone stuck with a competitor waits to be
 * written to. Max has one thread the writer drafts on first run. The inbox
 * and the account pages show something on first open. `pnpm
 * seed` runs this; it is idempotent by the workspace's sponsor.
 */

const TIMEZONE = 'Europe/Oslo'
const HOUR_MS = 3_600_000

/** The n8n Community, where Ada also answers: a Discourse forum, read by the forum reader. */
const N8N_FORUM: Forum = { origin: 'https://community.n8n.io', name: 'n8n Community', software: 'discourse' }

/** The forum's guidelines as the listener read them for each of Ada's categories there. */
const N8N_RULES =
  'Be civil. No spam and no advertising: share your own product only where it answers the question. Mark the reply that solved it.'

/** The classifier's read of a seeded thread: on topic, a question, scored a little lower the older it is. */
function seededFit(hoursAgo: number, reason: string): HeardFit {
  return {
    relevant: true,
    intent: 'question',
    replyWorthy: true,
    score: Math.max(0.6, 0.9 - hoursAgo * 0.01),
    confidence: 0.7,
    reason,
  }
}

export const run = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ workspaceId: Id<'workspaces'> }> => {
    // The demo is a fictional run for Formstep, the product Stepradar was first built for. A workspace set up for another
    // product is the operator's own: the demo's accounts would land in it, so the seed leaves it alone.
    const workspaces = await ctx.db.query('workspaces').collect()
    const existing = workspaces.find((workspace) => workspace.sponsorName === 'Formstep')
    if (existing) return { workspaceId: existing._id }
    if (workspaces.length > 0)
      throw new Error(
        "This backend is set up for your own product; the demo seed runs only on an empty one (seed:reset, given your product's name as confirm, wipes it)."
      )
    const now = Date.now()
    const workspaceId = await ctx.db.insert('workspaces', {
      sponsorName: 'Formstep',
      sponsorUrl: 'https://formstep.io',
      sponsorPitch: 'Forms that workflows and AI agents send to one customer; the answers come back into the flow.',
      sponsorProfile: SPONSOR_PROFILE,
      timezone: TIMEZONE,
    })

    const adaId = await ctx.db.insert('accounts', {
      workspaceId,
      handle: 'ada_automates',
      niche: 'n8n and workflow automation, for people at small companies who automate their own busywork',
      tone: 'Calm, precise, a little dry. Ada speaks in short sentences and says the point first. She never says "game changer" or "insane". She admits when a tool is the wrong choice. She calls readers "you", never "guys".',
      affiliationLine: "I'm building Formstep, so take this with salt.",
      platform: 'reddit',
      repliesPerDay: REPLIES_PER_DAY_DEFAULT,
      paused: false,
      listensIn: ['n8n', 'automation'],
      createdAt: now - 40 * DAY_MS,
    })
    const ada = await requireAccount(ctx, adaId)
    const maxId = await ctx.db.insert('accounts', {
      workspaceId,
      handle: 'max_builds',
      niche: 'Claude Code, MCP, and agents that do real work, for developers who want agents in production, not demos',
      tone: 'Curious, fast, honest about failures. Max says what the agent did, then what broke, and what he would do differently. He never promises an agent "just works". He says "the agent" not "the AI".',
      affiliationLine: 'I work on Formstep, so weigh this accordingly.',
      platform: 'reddit',
      repliesPerDay: 3,
      paused: false,
      listensIn: ['ClaudeAI'],
      createdAt: now - 10 * DAY_MS,
    })

    // Ada's rules and facts, the list the writer reads before every reply.
    await addMemory(ctx, ada, { kind: 'rule', text: 'never reply to politics', now: now - 5 * DAY_MS })
    await addMemory(ctx, ada, { kind: 'fact', text: "readers hate the word 'guys'", now: now - 2 * DAY_MS })
    await addMemory(ctx, ada, { kind: 'rule', text: "never name a customer's company without asking", now: now - 2 * DAY_MS + HOUR_MS })

    // Ada's replies by where they stand: drafts for the operator, replies the operator posted this week, and threads
    // passed on, one her rule covers.
    for (const reply of SEEDED_REPLIES) {
      const heardAt = now - reply.hoursAgo * HOUR_MS
      const where = seededThread(reply)
      const replyId = await ctx.db.insert('replies', {
        accountId: adaId,
        origin: reply.origin,
        inReplyTo: where.inReplyTo,
        thread: {
          ...where.thread,
          text: reply.post,
          postedAt: heardAt - HOUR_MS,
          author: reply.author,
          reach: reply.score,
          community: reply.subreddit,
        },
        fit: seededFit(reply.hoursAgo, reply.about ? `asks about ${reply.about}` : 'spoken to the account'),
        status: reply.status,
        text: reply.text,
        ...(reply.status === 'skipped' ? { skipReason: reply.skipReason } : {}),
        ...(reply.status === 'draft' ? { judgeNote: reply.judgeNote } : {}),
        operatorAsked: false,
        heardAt,
        writtenAt: heardAt + 5 * 60_000,
        ...(reply.status === 'posted'
          ? {
              posted: {
                kind: 'linked' as const,
                at: heardAt + HOUR_MS,
                url: commentUrl(reply.subreddit, postId(reply.key), adaCommentId(reply.key)),
                externalId: `t1_${adaCommentId(reply.key)}`,
              },
            }
          : {}),
        mock: true,
      })
      if (reply.key === SEEDED_BRIEF.key) await seedBrief(ctx, adaId, replyId, { text: reply.text, writtenAt: heardAt + 5 * 60_000 })
    }
    await seedComment(ctx, ada, now)
    await seedListenCounts(ctx, adaId, now)

    // Max: a thread heard this morning that the writer drafts on first run.
    const heardAt = now - HOUR_MS
    await ctx.db.insert('replies', {
      accountId: maxId,
      origin: 'search',
      inReplyTo: `t3_${postId('max1')}`,
      thread: {
        url: `https://www.reddit.com/r/ClaudeAI/comments/${postId('max1')}/`,
        title: "Which tool do you use to collect a customer's answers from inside an agent run?",
        text: 'Email threads are killing me.',
        postedAt: heardAt - HOUR_MS,
        author: { handle: 'devon_ships', name: 'devon_ships' },
        reach: 48,
        community: 'ClaudeAI',
      },
      fit: { ...seededFit(1, 'asks for a tool to collect answers in an agent run'), intent: 'recommendation' },
      status: 'heard',
      text: '',
      operatorAsked: false,
      heardAt,
      mock: true,
    })
    await enqueueJob(ctx, { kind: 'write_replies', accountId: maxId })

    // Ada on the n8n Community: the categories she has met, whose guidelines forbid advertising, and someone there
    // stuck with a competitor.
    const forumId = await ctx.db.insert('accounts', {
      workspaceId,
      handle: 'ada_automates',
      niche: 'n8n workflows for small teams, for n8n users stuck on a webhook, a retry or an error workflow',
      tone: 'Calm, precise, helpful first. Ada answers the question asked, with the node and the setting. She posts the workflow JSON only when it helps.',
      affiliationLine: "I'm building Formstep, so take this with salt.",
      platform: 'forum',
      forum: N8N_FORUM,
      repliesPerDay: REPLIES_PER_DAY_DEFAULT,
      paused: false,
      createdAt: now - 5 * DAY_MS,
    })
    for (const name of ['Questions', 'Help me Build my Workflow']) {
      await storeCommunityRules(
        ctx,
        forumId,
        { name, rulesText: N8N_RULES, selfPromotion: 'forbidden', reason: 'a rule forbids advertising' },
        now - 4 * DAY_MS
      )
    }
    const foundAt = now - 3 * HOUR_MS
    await ctx.db.insert('switchers', {
      accountId: forumId,
      ...SEEDED_SWITCHER,
      postedAt: foundAt - 2 * HOUR_MS,
      foundAt,
      status: 'new',
      mock: true,
    })
    await seedCompetitorCommunity(ctx, workspaceId, now)
    return { workspaceId }
  },
})

/**
 * What Ada's listener read and kept over the last weeks, for the account
 * page's counts (core/listenCounts.ts): r/n8n keeps a few, r/automation
 * keeps none of many, and the search found a customer by one query.
 */
async function seedListenCounts(ctx: MutationCtx, accountId: Id<'accounts'>, now: number): Promise<void> {
  const today = now - (now % DAY_MS)
  const counted: { daysAgo: number; place: Doc<'listenCounts'>['place']; read: number; kept: number }[] = [
    { daysAgo: 0, place: { kind: 'community', name: 'n8n' }, read: 9, kept: 1 },
    { daysAgo: 6, place: { kind: 'community', name: 'n8n' }, read: 17, kept: 2 },
    { daysAgo: 1, place: { kind: 'community', name: 'automation' }, read: 14, kept: 0 },
    { daysAgo: 9, place: { kind: 'community', name: 'automation' }, read: 13, kept: 0 },
    { daysAgo: 0, place: { kind: 'search', query: '"Typeform alternative"' }, read: 8, kept: 1 },
    { daysAgo: 2, place: { kind: 'search', query: '"client intake form"' }, read: 5, kept: 0 },
    { daysAgo: 3, place: { kind: 'search', query: '"switch from Jotform"' }, read: 2, kept: 0 },
  ]
  for (const { daysAgo, place, read, kept } of counted) {
    await ctx.db.insert('listenCounts', { accountId, day: today - daysAgo * DAY_MS, place, read, kept })
  }
}

/**
 * Jotform's answers, read for switchers (ADR 0011): on, last read two hours
 * ago, 23 questions read over the weeks and one kept, the switcher who waits
 * with no account. Typeform's community stays off.
 */
async function seedCompetitorCommunity(ctx: MutationCtx, workspaceId: Id<'workspaces'>, now: number): Promise<void> {
  const readAt = now - 2 * HOUR_MS
  const communityId = await ctx.db.insert('competitorCommunities', {
    workspaceId,
    site: 'jotform_answers',
    enabled: true,
    lastPass: { kind: 'read', at: readAt, read: 6, kept: 1 },
  })
  for (let index = 0; index < 22; index += 1) {
    await ctx.db.insert('competitorQuestions', {
      communityId,
      externalId: String(43_499_000 + index),
      outcome: 'not_stuck',
      readAt: readAt - (index % 9) * DAY_MS,
    })
  }
  const { quote, ...switcher } = SEEDED_COMMUNITY_SWITCHER
  await ctx.db.insert('competitorQuestions', { communityId, externalId: switcher.externalId, outcome: 'kept', readAt })
  await ctx.db.insert('switchers', {
    competitorCommunityId: communityId,
    ...switcher,
    community: null,
    quote,
    postedAt: readAt - 5 * HOUR_MS,
    foundAt: readAt,
    status: 'new',
    mock: true,
  })
}

async function requireAccount(ctx: MutationCtx, accountId: Id<'accounts'>): Promise<Doc<'accounts'>> {
  const account = await ctx.db.get(accountId)
  if (!account) throw new Error(`account ${accountId} vanished`)
  return account
}

/** A fake Reddit post id: base 36, as Reddit's are, from the seed's key. */
function postId(key: string): string {
  return `1gs${key.padStart(4, '0')}`
}

/** The id of the comment Ada posted as her reply in the seeded thread `key`. */
function adaCommentId(key: string): string {
  return `m4a${key.padStart(4, '0')}`
}

/** The id of someone's comment in the seeded thread `key`. */
function theirCommentId(key: string): string {
  return `m4b${key.padStart(4, '0')}`
}

function commentUrl(subreddit: string, post: string, comment: string): string {
  return `https://www.reddit.com/r/${subreddit}/comments/${post}/comment/${comment}/`
}

/**
 * Where a seeded reply answers on Reddit: a found post by its fullname, or a
 * comment under one of Ada's own replies.
 */
/** Mira's draft as Claude briefed it, with the comments read under it and a short draft chat (seedData's SEEDED_BRIEF). */
async function seedBrief(
  ctx: MutationCtx,
  accountId: Id<'accounts'>,
  replyId: Id<'replies'>,
  draft: { text: string; writtenAt: number }
): Promise<void> {
  const at = draft.writtenAt + 60_000
  await ctx.db.patch(replyId, {
    discussion: SEEDED_BRIEF.discussion,
    brief: { ...SEEDED_BRIEF.brief, draft: draft.text, at },
  })
  for (const [index, turn] of SEEDED_BRIEF.chat.entries()) {
    const askedAt = at + (index + 1) * 2 * 60_000
    const { draft: revised, ...said } = turn.answer
    await ctx.db.insert('draftChatTurns', {
      accountId,
      replyId,
      message: turn.message,
      draft: draft.text,
      askedAt,
      answer: {
        kind: 'answered',
        at: askedAt + 20_000,
        ...said,
        ...(revised === undefined ? {} : { draft: { text: revised, problems: [] } }),
      },
    })
  }
}

function seededThread(reply: SeededReply): { inReplyTo: string; thread: { url: string; title: string | null } } {
  if (reply.origin === 'comment') {
    return {
      inReplyTo: `t1_${theirCommentId(reply.key)}`,
      thread: { url: commentUrl(reply.subreddit, postId(reply.key), theirCommentId(reply.key)), title: null },
    }
  }
  return {
    inReplyTo: `t3_${postId(reply.key)}`,
    thread: { url: `https://www.reddit.com/r/${reply.subreddit}/comments/${postId(reply.key)}/`, title: reply.title },
  }
}

/**
 * A comment under the reply Ada posted two days ago, read this morning and
 * waiting for its answer, which the writer drafted.
 */
async function seedComment(ctx: MutationCtx, ada: Doc<'accounts'>, now: number): Promise<void> {
  const postedAt = now - 2 * HOUR_MS
  const externalId = `t1_${theirCommentId('5')}`
  const url = commentUrl('n8n', postId('5'), theirCommentId('5'))
  await ctx.db.insert('comments', {
    accountId: ada._id,
    externalId,
    inReplyTo: `t1_${adaCommentId('5')}`,
    author: { handle: 'tomtries', name: 'tomtries' },
    text: 'If I only have one weekend, workflow first or agents first?',
    url,
    community: 'n8n',
    postedAt,
    status: 'new',
    heardAt: now - HOUR_MS,
    mock: true,
  })
  await ctx.db.insert('replies', {
    accountId: ada._id,
    origin: 'comment',
    inReplyTo: externalId,
    thread: {
      url,
      title: null,
      text: 'If I only have one weekend, workflow first or agents first?',
      postedAt,
      author: { handle: 'tomtries', name: 'tomtries' },
      reach: null,
      community: 'n8n',
    },
    fit: seededFit(2, 'asks the account a follow-up'),
    status: 'draft',
    text: 'Workflow first. Build one that runs every day without you, then hand one decision in it to an agent.',
    judgeNote: 'It answers the question with an order to follow.',
    operatorAsked: false,
    heardAt: now - HOUR_MS,
    writtenAt: now - HOUR_MS + 5 * 60_000,
    mock: true,
  })
}

/**
 * Every table in the schema, which `reset` wipes, so it cannot forget one:
 * adding a table to schema.ts without adding it here is a type error.
 */
const TABLES = {
  workspaces: true,
  accounts: true,
  accountItems: true,
  replies: true,
  switchers: true,
  memories: true,
  communities: true,
  comments: true,
  jobs: true,
  droppedThreads: true,
  requests: true,
  extension: true,
  studio: true,
  modelRequests: true,
  session: true,
  listenCounts: true,
  draftChatTurns: true,
  competitorCommunities: true,
  competitorQuestions: true,
  backlinks: true,
  backlinkResults: true,
  trafficRanks: true,
  aiAnswers: true,
  rankedThreads: true,
  segments: true,
  prospects: true,
  prospectResults: true,
  segmentProposals: true,
  segmentChatTurns: true,
} satisfies Record<TableNames, true>

/**
 * Wipes the deployment so `run` seeds from nothing: every document in every
 * table, plus the pending scheduled functions (they would wake up to jobs
 * that no longer exist). One transaction, which fits a seed-sized
 * deployment; a deployment with more than a few thousand rows needs this in
 * batches.
 *
 * A local backend holds the operator's own workspace, which may be named
 * Formstep like the demo's, so nothing tells the two apart: `confirm` names
 * the product of every workspace on the backend, or nothing is deleted.
 */
export const reset = internalMutation({
  args: { confirm: v.string() },
  handler: async (ctx, args): Promise<{ deleted: number }> => {
    const workspaces = await ctx.db.query('workspaces').collect()
    if (workspaces.some((workspace) => workspace.sponsorName !== args.confirm.trim()))
      throw refusal(
        "Reset deletes everything on this backend, your workspace with it: give your product's name as confirm to say you mean it."
      )
    let deleted = 0
    for (const scheduled of await ctx.db.system.query('_scheduled_functions').collect()) {
      if (scheduled.state.kind === 'pending') await ctx.scheduler.cancel(scheduled._id)
    }
    for (const table of Object.keys(TABLES) as TableNames[]) {
      for (const row of await ctx.db.query(table).collect()) {
        await ctx.db.delete(row._id)
        deleted += 1
      }
    }
    return { deleted }
  },
})
