import {
  emptySponsorProfile,
  placeOf,
  REPLIES_PER_DAY_DEFAULT,
  type ReplyOrigin,
  type Platform,
  type HeardFit,
  type Forum,
  type PlatformPlace,
} from '@stepradar/shared'
import type { Doc, Id } from '../src/_generated/dataModel'
import type { MutationCtx } from '../src/_generated/server'

/**
 * Rows for tests of the core rules that need a database but not the whole
 * seed: one workspace, one account, and replies at exactly the status a test
 * names. Every row is inserted as it is, so no rule runs and nothing is
 * scheduled.
 */

export const TIMEZONE = 'Europe/Oslo'

/** How the classifier read a fixture reply's post: on topic and worth an answer. */
export const HEARD_FIT: HeardFit = {
  relevant: true,
  intent: 'question',
  replyWorthy: true,
  score: 0.8,
  confidence: 0.7,
  reason: 'about the niche',
}

/** The n8n Community as the setup finds it: a Discourse forum, read by the forum reader. */
export const N8N_FORUM: Forum = { origin: 'https://community.n8n.io', name: 'n8n Community', software: 'discourse' }

/** The account's place: the n8n Community unless the test names another platform or forum. */
function placeOfFields(fields: { platform?: Platform; forum?: Forum }): PlatformPlace {
  if (fields.platform !== undefined && fields.platform !== 'forum') return { platform: fields.platform }
  return { platform: 'forum', forum: fields.forum ?? N8N_FORUM }
}

export async function insertAccount(
  ctx: MutationCtx,
  fields: { handle?: string; platform?: Platform; forum?: Forum } = {}
): Promise<Doc<'accounts'>> {
  const workspaceId = await ctx.db.insert('workspaces', {
    sponsorName: 'Formstep',
    sponsorUrl: 'https://formstep.io',
    sponsorPitch: 'Forms that workflows and AI agents send to one customer; the answers come back into the flow.',
    sponsorProfile: emptySponsorProfile(),
    timezone: TIMEZONE,
  })
  const accountId = await ctx.db.insert('accounts', {
    workspaceId,
    handle: fields.handle ?? 'ada_automates',
    niche: 'n8n',
    tone: 'calm',
    affiliationLine: "I'm building Formstep, so take this with salt.",
    ...placeOfFields(fields),
    repliesPerDay: REPLIES_PER_DAY_DEFAULT,
    paused: false,
    createdAt: Date.now(),
  })
  const account = await ctx.db.get(accountId)
  if (!account) throw new Error('account vanished')
  return account
}

/**
 * Where a posted fixture reply answers and went out, by a fresh id: on Reddit
 * a post and the comment under it, on a forum a topic and a post in it.
 */
function postedWhere(account: Doc<'accounts'>, id: number): { thread: string; inReplyTo: string; posted: string; externalId: string } {
  const place = placeOf(account)
  if (place.platform === 'reddit') {
    const post = `https://www.reddit.com/r/n8n/comments/p${id.toString(36)}/`
    return {
      thread: post,
      inReplyTo: `t3_p${id.toString(36)}`,
      posted: `${post}comment/c${id.toString(36)}/`,
      externalId: `t1_c${id.toString(36)}`,
    }
  }
  if (place.platform === 'forum') {
    const topic = `${place.forum.origin}/t/webhook-retries/${id}`
    return { thread: topic, inReplyTo: String(id), posted: `${topic}/2`, externalId: `${id}/2` }
  }
  if (place.platform === 'x')
    return {
      thread: `https://x.com/someone/status/${id}`,
      inReplyTo: String(id),
      posted: `https://x.com/ada/status/${id + 1}`,
      externalId: String(id + 1),
    }
  // On LinkedIn the operator's comment is linked by the post it is under, as LinkedIn's own Copy link gives it.
  const post = `urn:li:share:${id}`
  return {
    thread: `https://www.linkedin.com/feed/update/${post}/`,
    inReplyTo: post,
    posted: `https://www.linkedin.com/feed/update/${post}/`,
    externalId: post,
  }
}

/** A reply the operator posted, by its link. */
export async function insertPostedReply(
  ctx: MutationCtx,
  account: Doc<'accounts'>,
  fields: { heardAt: number; origin?: ReplyOrigin }
): Promise<Id<'replies'>> {
  const where = postedWhere(account, Math.floor(Math.random() * 1e9))
  return ctx.db.insert('replies', {
    accountId: account._id,
    origin: fields.origin ?? 'search',
    inReplyTo: where.inReplyTo,
    thread: {
      url: where.thread,
      title: 'Webhook retries',
      text: 'A post',
      postedAt: fields.heardAt,
      author: { handle: 'dana', name: 'dana' },
      reach: 30,
      community: null,
    },
    fit: HEARD_FIT,
    status: 'posted',
    text: 'A reply.',
    operatorAsked: false,
    heardAt: fields.heardAt,
    writtenAt: fields.heardAt,
    posted: { kind: 'linked', at: fields.heardAt, url: where.posted, externalId: where.externalId },
    mock: true,
  })
}
