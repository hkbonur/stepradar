import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import { internalMutation, internalQuery, type ActionCtx, type QueryCtx } from '../_generated/server'
import { accountBriefOf } from '../core/accounts'
import { messageDisclosureProblems } from '../core/disclosure'
import { writerMemory } from '../core/memory'
import { workspaceOf } from '../core/workspace'
import { refusal } from '../lib/errors'
import { llmProvider, type SwitcherMessageBrief } from '../providers/llm'
import { draftChecked } from './drafting'
import { COMPETITOR_COMMUNITIES, messageShapeProblems, writingTells } from '@stepradar/shared'

/**
 * A message to a switcher (core/switchers.ts), drafted only when the
 * operator asks (ADR 0007): written once, and once more with the problems
 * named; a second miss is refused with them, since nothing waits on it.
 * One found with no account (a competitor community's, ADR 0011) is written
 * in the tone, rules and affiliation line of `voiceId`, the account the
 * operator picks. Its asks of the session end by `asksBy`, its action's
 * deadline.
 */
export async function draftSwitcherMessage(
  ctx: ActionCtx,
  args: { switcherId: Id<'switchers'>; voiceId?: Id<'accounts'> },
  asksBy: number
): Promise<string> {
  const { switcherId } = args
  const brief: SwitcherMessageBrief = await ctx.runQuery(internal.internal.switchers.messageBrief, args)
  const { draft, problems } = await draftChecked(
    (next: SwitcherMessageBrief) => llmProvider(ctx, asksBy).writeSwitcherMessage(next),
    brief,
    {
      problemsOf: (text) => [...messageShapeProblems(text), ...messageDisclosureProblems(text, brief)],
      tellsOf: (text) => writingTells(text, [brief.affiliationLine]),
    }
  )
  if (problems.length > 0) throw refusal(`The writer could not draft a message that keeps the rules: ${problems.join(' ')}`)
  await ctx.runMutation(internal.internal.switchers.storeMessage, { switcherId, text: draft })
  return draft
}

/** What the writer reads for a switcher's message: their post, what they are stuck on, the sponsor and the account. */
export const messageBrief = internalQuery({
  args: { switcherId: v.id('switchers'), voiceId: v.optional(v.id('accounts')) },
  handler: async (ctx, args): Promise<SwitcherMessageBrief> => {
    const switcher = await ctx.db.get(args.switcherId)
    if (switcher === null) throw refusal('This person is no longer on the list.')
    if (switcher.status !== 'new') throw refusal(`You already marked ${switcher.author.handle} as ${switcher.status}.`)
    const { account, wroteOn } = await voiceOf(ctx, switcher, args.voiceId)
    const workspace = await workspaceOf(ctx, account)
    return {
      account: accountBriefOf(account),
      wroteOn,
      thread: { title: switcher.title, text: switcher.text, authorName: switcher.author.name },
      stuckWith: switcher.stuckWith,
      sponsorName: workspace.sponsorName,
      sponsorPitch: workspace.sponsorPitch,
      affiliationLine: account.affiliationLine,
      memory: await writerMemory(ctx, account._id),
      problems: [],
    }
  },
})

/**
 * Whose tone a message is in, and where its switcher wrote: the account
 * whose listener found them, on its own place; or, for one found in a
 * competitor community, the account the operator picked.
 */
async function voiceOf(
  ctx: { db: QueryCtx['db'] },
  switcher: Doc<'switchers'>,
  voiceId: Id<'accounts'> | undefined
): Promise<{ account: Doc<'accounts'>; wroteOn: SwitcherMessageBrief['wroteOn'] }> {
  if (switcher.accountId !== undefined) {
    const account = await ctx.db.get(switcher.accountId)
    if (account === null) throw new Error(`switcher ${switcher._id} has no account`)
    return { account, wroteOn: { kind: 'account' } }
  }
  if (switcher.competitorCommunityId === undefined) throw new Error(`switcher ${switcher._id} was found nowhere`)
  const community = await ctx.db.get(switcher.competitorCommunityId)
  if (community === null) throw new Error(`switcher ${switcher._id} has no competitor community`)
  if (voiceId === undefined) throw refusal('Pick the account whose tone the message is in.')
  const account = await ctx.db.get(voiceId)
  if (account === null) throw refusal('That account is gone: pick another.')
  return { account, wroteOn: { kind: 'competitor_community', name: COMPETITOR_COMMUNITIES[community.site].name } }
}

/** Keeps the drafted message on the switcher, in place of an earlier one. */
export const storeMessage = internalMutation({
  args: { switcherId: v.id('switchers'), text: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.switcherId, { message: { text: args.text, draftedAt: Date.now() } })
  },
})
