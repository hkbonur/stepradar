import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import { internalMutation, internalQuery, type ActionCtx, type QueryCtx } from '../_generated/server'
import { accountBriefOf } from '../core/accounts'
import { messageDisclosureProblems, type MessageSender } from '../core/disclosure'
import { writerMemory } from '../core/memory'
import { requireWorkspace } from '../core/workspace'
import { refusal } from '../lib/errors'
import { llmProvider, type SwitcherMessageBrief } from '../providers/llm'
import { draftChecked } from './drafting'
import { COMPETITOR_COMMUNITIES, messageShapeProblems, writingGuideFor, writingTells } from '@stepradar/shared'

/**
 * A message to a switcher (core/switchers.ts), drafted only when the
 * operator asks (ADR 0007), after their writing guide: written once, and
 * once more with the problems named; a second miss is refused with them,
 * since nothing waits on it. One found with no account (a competitor
 * community's, ADR 0011) is written as the operator themselves (ADR 0016).
 * Its asks of the session end by `asksBy`, its action's deadline.
 */
export async function draftSwitcherMessage(ctx: ActionCtx, args: { switcherId: Id<'switchers'> }, asksBy: number): Promise<string> {
  const { switcherId } = args
  const brief: SwitcherMessageBrief = await ctx.runQuery(internal.internal.switchers.messageBrief, args)
  const sender: MessageSender =
    brief.from.kind === 'account' ? { kind: 'account', affiliationLine: brief.from.affiliationLine } : { kind: 'founder' }
  const { draft, problems } = await draftChecked(
    (next: SwitcherMessageBrief) => llmProvider(ctx, asksBy).writeSwitcherMessage(next),
    brief,
    {
      problemsOf: (text) => [...messageShapeProblems(text), ...messageDisclosureProblems(text, { sponsorName: brief.sponsorName, sender })],
      tellsOf: (text) => writingTells(text, sender.kind === 'account' ? [sender.affiliationLine] : []),
    }
  )
  if (problems.length > 0) throw refusal(`The writer could not draft a message that keeps the rules: ${problems.join(' ')}`)
  await ctx.runMutation(internal.internal.switchers.storeMessage, { switcherId, text: draft })
  return draft
}

/** What the writer reads for a switcher's message: their post, what they are stuck on, the sponsor, who it comes from and the guide. */
export const messageBrief = internalQuery({
  args: { switcherId: v.id('switchers') },
  handler: async (ctx, args): Promise<SwitcherMessageBrief> => {
    const switcher = await ctx.db.get(args.switcherId)
    if (switcher === null) throw refusal('This person is no longer on the list.')
    if (switcher.status !== 'new') throw refusal(`You already marked ${switcher.author.handle} as ${switcher.status}.`)
    const workspace = await requireWorkspace(ctx)
    return {
      from: await fromOf(ctx, switcher),
      thread: { title: switcher.title, text: switcher.text, authorName: switcher.author.name },
      stuckWith: switcher.stuckWith,
      sponsorName: workspace.sponsorName,
      sponsorPitch: workspace.sponsorPitch,
      guide: writingGuideFor(workspace.writingGuides, 'switcher_message'),
      problems: [],
    }
  },
})

/**
 * Who a message comes from: the account whose listener found them, on its
 * own place; or, for one found in a competitor community, the operator.
 */
async function fromOf(ctx: { db: QueryCtx['db'] }, switcher: Doc<'switchers'>): Promise<SwitcherMessageBrief['from']> {
  if (switcher.accountId !== undefined) {
    const account = await ctx.db.get(switcher.accountId)
    if (account === null) throw new Error(`switcher ${switcher._id} has no account`)
    return {
      kind: 'account',
      account: accountBriefOf(account),
      affiliationLine: account.affiliationLine,
      memory: await writerMemory(ctx, account._id),
    }
  }
  if (switcher.competitorCommunityId === undefined) throw new Error(`switcher ${switcher._id} was found nowhere`)
  const community = await ctx.db.get(switcher.competitorCommunityId)
  if (community === null) throw new Error(`switcher ${switcher._id} has no competitor community`)
  return { kind: 'founder', communityName: COMPETITOR_COMMUNITIES[community.site].name }
}

/** Keeps the drafted message on the switcher, in place of an earlier one. */
export const storeMessage = internalMutation({
  args: { switcherId: v.id('switchers'), text: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.switcherId, { message: { text: args.text, draftedAt: Date.now() } })
  },
})
