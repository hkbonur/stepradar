import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Id } from '../_generated/dataModel'
import { internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import { accountBriefOf, voiceBriefOf } from '../core/accounts'
import { messageDisclosureProblems } from '../core/disclosure'
import { writerMemory } from '../core/memory'
import { workspaceOf } from '../core/workspace'
import { refusal } from '../lib/errors'
import { llmProvider, type SwitcherMessageBrief } from '../providers/llm'
import { draftChecked } from './drafting'
import { messageShapeProblems, writingTells } from '@stepradar/shared'

/**
 * A message to a switcher (core/switchers.ts), drafted only when the
 * operator asks (ADR 0007): written once, and once more with the problems
 * named; a second miss is refused with them, since nothing waits on it.
 */
export async function draftSwitcherMessage(ctx: ActionCtx, switcherId: Id<'switchers'>): Promise<string> {
  const brief: SwitcherMessageBrief = await ctx.runQuery(internal.internal.switchers.messageBrief, { switcherId })
  const keys = await ctx.runQuery(internal.internal.keys.stored, {})
  const { draft, problems } = await draftChecked((next: SwitcherMessageBrief) => llmProvider(keys).writeSwitcherMessage(next), brief, {
    problemsOf: (text) => [...messageShapeProblems(text), ...messageDisclosureProblems(text, brief)],
    tellsOf: (text) => writingTells(text, [brief.affiliationLine]),
  })
  if (problems.length > 0) throw refusal(`The writer could not draft a message that keeps the rules: ${problems.join(' ')}`)
  await ctx.runMutation(internal.internal.switchers.storeMessage, { switcherId, text: draft })
  return draft
}

/** What the writer reads for a switcher's message: their post, what they are stuck on, the sponsor and the account. */
export const messageBrief = internalQuery({
  args: { switcherId: v.id('switchers') },
  handler: async (ctx, args): Promise<SwitcherMessageBrief> => {
    const switcher = await ctx.db.get(args.switcherId)
    if (switcher === null) throw refusal('This person is no longer on the list.')
    if (switcher.status !== 'new') throw refusal(`You already marked ${switcher.author.handle} as ${switcher.status}.`)
    const account = await ctx.db.get(switcher.accountId)
    if (account === null) throw new Error(`switcher ${switcher._id} has no account`)
    const workspace = await workspaceOf(ctx, account)
    const directives = await ctx.db
      .query('directives')
      .withIndex('by_account_active', (q) => q.eq('accountId', account._id).eq('active', true))
      .collect()
    return {
      account: accountBriefOf(account),
      platform: account.platform,
      thread: { title: switcher.title, text: switcher.text, authorName: switcher.author.name },
      stuckWith: switcher.stuckWith,
      sponsorName: workspace.sponsorName,
      sponsorPitch: workspace.sponsorPitch,
      affiliationLine: account.affiliationLine,
      memory: await writerMemory(ctx, account._id, workspace.sponsorName),
      directives: directives.map((directive) => directive.text),
      voice: voiceBriefOf(account),
      problems: [],
    }
  },
})

/** Keeps the drafted message on the switcher, in place of an earlier one. */
export const storeMessage = internalMutation({
  args: { switcherId: v.id('switchers'), text: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.patch(args.switcherId, { message: { text: args.text, draftedAt: Date.now() } })
  },
})
