import { v } from 'convex/values'
import { REPLIES_PER_DAY_DEFAULT, voiceStats, voicedPostOf, type Forum, type HeardFit } from '@stepradar/shared'
import type { Doc, Id, TableNames } from '../_generated/dataModel'
import { internalMutation, type MutationCtx } from '../_generated/server'
import { insertAccountPosts, topOriginalsOf } from '../core/history'
import { addMemory } from '../core/memory'
import { storeCommunityRules } from '../core/communities'
import { enqueueJob } from '../jobs/queue'
import { ADA_VOICE_TEXT, SEEDED_REPLIES, SEEDED_SWITCHER, SPONSOR_PROFILE, adaXHistory } from './seedData'

/**
 * The demo workspace: two X accounts and Ada's account on the n8n Community
 * forum, with the two categories she takes part in. Ada took over an X
 * account with its history and learned voice; her replies wait by where they
 * stand (drafts for the operator, posted, passed on), a comment under one
 * she posted waits with its drafted answer, and her rules and facts are on
 * her page. On the forum, someone stuck with a competitor waits to be
 * written to. Max has one thread the writer drafts on first run. Today, the
 * replies pages and the Posted page show something on first open. `pnpm
 * seed` runs this; it is idempotent by workspace name.
 */

const TIMEZONE = 'Europe/Oslo'
const DAY_MS = 86_400_000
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
  args: { appUrl: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ workspaceId: Id<'workspaces'> }> => {
    // The demo is a fictional run for Formstep, the product Stepradar was first built for. A workspace set up for another
    // product is the operator's own: the demo's accounts would land in it, so the seed leaves it alone.
    const workspaces = await ctx.db.query('workspaces').collect()
    const existing = workspaces.find((workspace) => workspace.name === 'Formstep')
    if (existing) return { workspaceId: existing._id }
    if (workspaces.length > 0)
      throw new Error('This backend is set up for your own product; the demo seed runs only on an empty one (pnpm seed:fresh wipes it).')
    const now = Date.now()
    const workspaceId = await ctx.db.insert('workspaces', {
      name: 'Formstep',
      sponsorName: 'Formstep',
      sponsorUrl: 'https://formstep.io',
      sponsorPitch: 'Forms that workflows and AI agents send to one customer; the answers come back into the flow.',
      sponsorProfile: SPONSOR_PROFILE,
      appUrl: args.appUrl ?? 'http://localhost:3300',
    })

    const adaId = await ctx.db.insert('accounts', {
      workspaceId,
      name: 'Ada Automates',
      handle: 'ada_automates',
      niche: 'n8n and workflow automation for small teams',
      audience: 'people at small companies who automate their own busywork',
      tone: 'calm, precise, a little dry',
      bio: 'One n8n fix a day. No fluff, no plugins you do not need.',
      bible:
        'Ada speaks in short sentences and says the point first. She never says "game changer" or "insane". She admits when a tool is the wrong choice. She calls readers "you", never "guys".',
      affiliationLine: "I'm building Formstep, so take this with salt.",
      pillars: ['n8n tutorials', 'AI agent workflows', 'Automation fails'],
      platform: 'x',
      sponsorDial: 0.4,
      repliesPerDay: REPLIES_PER_DAY_DEFAULT,
      paused: false,
      timezone: TIMEZONE,
      createdAt: now - 40 * DAY_MS,
    })
    const ada = await requireAccount(ctx, adaId)
    const maxId = await ctx.db.insert('accounts', {
      workspaceId,
      name: 'Max Builds Agents',
      handle: 'max_builds',
      niche: 'Claude Code, MCP, and agents that do real work',
      audience: 'developers who want agents in production, not demos',
      tone: 'curious, fast, honest about failures',
      bio: 'I build an AI agent a week and say where it broke.',
      bible:
        'Max says what the agent did, then what broke, and what he would do differently. He never promises an agent "just works". He says "the agent" not "the AI".',
      affiliationLine: 'I work on Formstep, so weigh this accordingly.',
      pillars: ['Claude Code recipes', 'MCP servers', 'Agents in production'],
      platform: 'x',
      sponsorDial: 0.3,
      repliesPerDay: 3,
      paused: false,
      timezone: TIMEZONE,
      createdAt: now - 10 * DAY_MS,
    })

    // Ada took over an X account that already had a history: the hand-written posts and replies, and the voice
    // the analyst learned from them, with her five most engaging originals marked as examples.
    const adaHistory = adaXHistory(now)
    await insertAccountPosts(ctx, { accountId: adaId, source: 'mock', posts: adaHistory })
    for (const example of await topOriginalsOf(ctx, adaId, 5)) await ctx.db.patch(example._id, { example: true })
    await ctx.db.patch(adaId, { voice: { ...ADA_VOICE_TEXT, ...voiceStats(adaHistory.map(voicedPostOf)), learnedAt: now - 3 * DAY_MS } })

    // Ada's rules and facts, the list the writer reads before every reply.
    await addMemory(ctx, ada, { kind: 'rule', text: 'never reply to politics', now: now - 5 * DAY_MS })
    await addMemory(ctx, ada, { kind: 'fact', text: "readers hate the word 'guys'", now: now - 2 * DAY_MS })
    await addMemory(ctx, ada, { kind: 'rule', text: "never name a customer's company without asking", now: now - 2 * DAY_MS + HOUR_MS })

    // Ada's replies by where they stand: drafts for the operator, replies the operator posted this week, and threads
    // passed on, one her rule covers.
    for (const reply of SEEDED_REPLIES) {
      const heardAt = now - reply.hoursAgo * HOUR_MS
      await ctx.db.insert('replies', {
        accountId: adaId,
        origin: reply.origin,
        inReplyTo: `seed-x-post-${reply.key}`,
        thread: {
          url: `https://x.com/${reply.author.handle}/status/${xId('185', reply.key)}`,
          title: null,
          text: reply.post,
          postedAt: heardAt - HOUR_MS,
          author: { handle: reply.author.handle, name: reply.author.name },
          reach: reply.author.followers,
          community: null,
        },
        pillar: reply.pillar,
        fit: seededFit(reply.hoursAgo, reply.pillar ? `asks about ${reply.pillar}` : 'spoken to the account'),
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
                url: `https://x.com/ada_automates/status/${xId('186', reply.key)}`,
                externalId: xId('186', reply.key),
              },
            }
          : {}),
        mock: true,
      })
    }
    await seedComment(ctx, ada, now)

    // Max: a thread heard this morning that the writer drafts on first run.
    const heardAt = now - HOUR_MS
    await ctx.db.insert('replies', {
      accountId: maxId,
      origin: 'search',
      inReplyTo: 'seed-x-post-max-1',
      thread: {
        url: `https://x.com/devon_ships/status/${xId('187', '1')}`,
        title: null,
        text: "Which tool do you use to collect a customer's answers from inside an agent run? Email threads are killing me.",
        postedAt: heardAt - HOUR_MS,
        author: { handle: 'devon_ships', name: 'Devon Hale' },
        reach: 2_300,
        community: null,
      },
      pillar: 'Agents in production',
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
      name: 'Ada on the n8n forum',
      handle: 'ada_automates',
      niche: 'n8n workflows for small teams',
      audience: 'n8n users stuck on a webhook, a retry or an error workflow',
      tone: 'calm, precise, helpful first',
      bio: 'I answer n8n questions with the setting that fixed it for me.',
      bible: 'Ada answers the question asked, with the node and the setting. She posts the workflow JSON only when it helps.',
      affiliationLine: "I'm building Formstep, so take this with salt.",
      pillars: ['webhooks', 'error workflows', 'forms in workflows'],
      platform: 'forum',
      forum: N8N_FORUM,
      sponsorDial: 0.1,
      repliesPerDay: REPLIES_PER_DAY_DEFAULT,
      paused: false,
      timezone: TIMEZONE,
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
    return { workspaceId }
  },
})

async function requireAccount(ctx: MutationCtx, accountId: Id<'accounts'>): Promise<Doc<'accounts'>> {
  const account = await ctx.db.get(accountId)
  if (!account) throw new Error(`account ${accountId} vanished`)
  return account
}

/** A fake X status id: a fixed prefix and the seed's key, digits only, as X's are. */
function xId(prefix: string, key: string): string {
  return `${prefix}${key.padStart(16, '0')}`
}

/**
 * A comment under the reply Ada posted two days ago, read this morning and
 * waiting for its answer, which the writer drafted.
 */
async function seedComment(ctx: MutationCtx, ada: Doc<'accounts'>, now: number): Promise<void> {
  const postedAt = now - 2 * HOUR_MS
  const externalId = xId('188', '1')
  await ctx.db.insert('comments', {
    accountId: ada._id,
    externalId,
    inReplyTo: xId('186', '5'),
    author: { handle: 'tomtries', name: 'Tom Ek' },
    text: 'If I only have one weekend, workflow first or agents first?',
    url: `https://x.com/tomtries/status/${externalId}`,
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
      url: `https://x.com/tomtries/status/${externalId}`,
      title: null,
      text: 'If I only have one weekend, workflow first or agents first?',
      postedAt,
      author: { handle: 'tomtries', name: 'Tom Ek' },
      reach: null,
      community: null,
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
 * Every table in the schema and whether `reset` wipes it, so it cannot
 * forget one: adding a table to schema.ts without adding it here is a type
 * error. The operator's provider keys are no demo data, so a reset keeps
 * them.
 */
const TABLES = {
  workspaces: true,
  accounts: true,
  accountPosts: true,
  accountCounts: true,
  replies: true,
  switchers: true,
  memories: true,
  connections: true,
  communities: true,
  comments: true,
  notifications: true,
  pushSubscriptions: true,
  checklistItems: true,
  jobs: true,
  providerKeys: false,
} satisfies Record<TableNames, boolean>

/**
 * Wipes the deployment so `run` seeds from nothing: every document in every
 * table but the provider keys, plus the pending scheduled functions (they would wake up to jobs
 * that no longer exist). One transaction, which fits a seed-sized
 * deployment; a deployment with more than a few thousand rows needs this in
 * batches.
 */
export const reset = internalMutation({
  args: {},
  handler: async (ctx): Promise<{ deleted: number }> => {
    let deleted = 0
    for (const scheduled of await ctx.db.system.query('_scheduled_functions').collect()) {
      if (scheduled.state.kind === 'pending') await ctx.scheduler.cancel(scheduled._id)
    }
    for (const table of (Object.keys(TABLES) as TableNames[]).filter((name) => TABLES[name])) {
      for (const row of await ctx.db.query(table).collect()) {
        await ctx.db.delete(row._id)
        deleted += 1
      }
    }
    return { deleted }
  },
})
