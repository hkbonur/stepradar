import {
  asksAboutSponsor,
  namesSponsor,
  wentOutAt,
  writingGuideFor,
  type DiscussionPost,
  type WritingGuides,
  sameCommunity,
} from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import type { ReplyBrief } from '../providers/llm'
import { accountBriefOf } from './accounts'
import { communitiesOf } from './communities'
import { DISCLOSURE_WINDOW_MS, mayNameSponsor, type DisclosureContext } from './disclosure'
import { writerMemory, type WriterMemory } from './memory'
import { postedLately, postedReplies, repliesWithStatus } from './replies'
import { workspaceOf } from './workspace'

/**
 * What the writer reads for an account's replies, beside the thread: the
 * sponsor, the sponsor dial's week, the communities' rules, the operator's
 * rules and facts and the replies posted lately. The writer reads it for a
 * new draft (internal/replies.ts), and the brief and the draft chat for one
 * that waits (internal/brief.ts), so all three keep the same rules.
 */

type Reader = { db: QueryCtx['db'] }

export interface WriterInputs {
  account: Doc<'accounts'>
  sponsorName: string
  sponsorPitch: string
  /** The products people compare the sponsor with (the sponsor's profile). */
  competitors: string[]
  /** The replies posted within the disclosure window, and how many named the sponsor (core/disclosure.ts, rule 4). */
  week: { posted: number; named: number }
  /** The account's communities by name, with their rules as last read. */
  communities: Doc<'communities'>[]
  memory: WriterMemory
  /** The workspace's writing guides, the operator's own where they wrote one (shared `writingGuideFor`). */
  guides: WritingGuides | undefined
  /** The replies the operator posted lately, newest first (core/replies.ts `postedLately`). */
  posted: string[]
}

/**
 * The writer's inputs for the account. The week counts every draft that
 * waits as posted, naming the sponsor or not, since the operator may post
 * it, but none on a ranked thread; `except` leaves one out, the draft a brief or a chat is about, so it
 * does not count against itself.
 */
export async function writerInputsOf(ctx: Reader, account: Doc<'accounts'>, except?: Id<'replies'>): Promise<WriterInputs> {
  const workspace = await workspaceOf(ctx, account)
  // A reply on a ranked thread is outside the dial both ways: it neither fills it nor makes room (ADR 0018).
  const dialed = (reply: Doc<'replies'>) => reply.origin !== 'ranked'
  const posted = (await postedReplies(ctx, account._id)).filter(
    (reply) => dialed(reply) && wentOutAt(reply) >= Date.now() - DISCLOSURE_WINDOW_MS
  )
  const drafts = (await repliesWithStatus(ctx, account._id, 'draft')).filter((reply) => dialed(reply) && reply._id !== except)
  // An answer to a thread that asks about the sponsor names it asked, so the dial counts only the others (ADR 0007).
  const namedUnasked = (reply: Doc<'replies'>) =>
    namesSponsor(reply.text, workspace.sponsorName) && !asksAboutSponsor(reply.thread, workspace.sponsorName)
  return {
    account,
    sponsorName: workspace.sponsorName,
    sponsorPitch: workspace.sponsorPitch,
    competitors: workspace.sponsorProfile.competitors,
    week: {
      posted: posted.length + drafts.length,
      named: posted.filter(namedUnasked).length + drafts.filter(namedUnasked).length,
    },
    communities: await communitiesOf(ctx, account._id),
    memory: await writerMemory(ctx, account._id),
    guides: workspace.writingGuides,
    posted: await postedLately(ctx, account._id),
  }
}

/** The thread's community, as the listener read its rules; null where the thread has none, or the rules were never read. */
export function communityOf(inputs: WriterInputs, reply: Doc<'replies'>): Doc<'communities'> | null {
  const name = reply.thread.community
  if (name === null) return null
  return inputs.communities.find((community) => sameCommunity(community.name, name)) ?? null
}

/** The ground rules' context for one reply (core/disclosure.ts), at the dial's `week`. */
export function disclosureOf(
  inputs: WriterInputs,
  reply: Doc<'replies'>,
  community: Doc<'communities'> | null,
  week: DisclosureContext['week']
): DisclosureContext {
  return {
    platform: inputs.account.platform,
    sponsorName: inputs.sponsorName,
    affiliationLine: inputs.account.affiliationLine,
    community: community === null ? null : { name: community.name, selfPromotion: community.selfPromotion },
    week,
    operatorAsked: reply.operatorAsked,
    threadNamesSponsor: asksAboutSponsor(reply.thread, inputs.sponsorName),
    ranked: reply.origin === 'ranked',
  }
}

/** What the writer asks for one reply (providers/llm `ReplyBrief`). */
export function replyBriefOf(
  inputs: WriterInputs,
  reply: Doc<'replies'>,
  community: Doc<'communities'> | null,
  disclosure: DisclosureContext,
  discussion: DiscussionPost[] | null
): ReplyBrief {
  const { account } = inputs
  return {
    account: accountBriefOf(account),
    platform: account.platform,
    origin: reply.origin,
    thread: reply.thread,
    google: reply.google ?? null,
    sponsorName: inputs.sponsorName,
    sponsorPitch: inputs.sponsorPitch,
    affiliationLine: account.affiliationLine,
    mayNameSponsor: mayNameSponsor(disclosure),
    names: reply.names === undefined ? null : { term: reply.names, competitor: inputs.competitors.includes(reply.names) },
    community: community === null ? null : { name: community.name, rules: community.rulesText },
    operatorAsked: reply.operatorAsked,
    memory: inputs.memory,
    guide: writingGuideFor(inputs.guides, reply.origin === 'comment' ? 'comment_answer' : 'reply'),
    posted: inputs.posted,
    discussion,
    problems: [],
  }
}
