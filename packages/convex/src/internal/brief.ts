import { replyProblems, writingTells, type DiscussionPost, type DraftBrief } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc, Id } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery, type ActionCtx } from '../_generated/server'
import { accountBriefOf } from '../core/accounts'
import { failBrief, keepBrief, startBrief } from '../core/brief'
import { disclosureProblems, sponsorPolicy, type DisclosureContext } from '../core/disclosure'
import { asksDeadline } from '../core/model'
import { communityOf, disclosureOf, writerInputsOf, type WriterInputs } from '../core/writing'
import { failureOf, refusal } from '../lib/errors'
import { draftBriefValidator } from '../lib/validators'
import { llmProvider, type BriefAnswer, type DraftAsk, type LlmProvider } from '../providers/llm'
import { draftChecked } from './drafting'

/**
 * The brief on a reply draft (core/brief.ts, ADR 0012): what Claude is
 * asked, and how its answer is checked before the operator reads it. Every
 * alternative reply keeps the writer's rules: one that breaks a ground rule
 * or shows a writing tell is asked for again once, and one still breaking a
 * ground rule after is kept with its problems, which the studio shows in
 * place of Use this.
 */

/** A draft that waits, with what the writer reads for its account; the dial's week leaves the draft itself out. */
export const draftContext = internalQuery({
  args: { replyId: v.id('replies') },
  handler: async (ctx, args): Promise<{ reply: Doc<'replies'>; inputs: WriterInputs }> => {
    const reply = await ctx.db.get(args.replyId)
    if (reply === null) throw new Error(`reply ${args.replyId} not found`)
    if (reply.status !== 'draft') throw refusal('This draft no longer waits for you.')
    const account = await ctx.db.get(reply.accountId)
    if (account === null) throw new Error(`account ${reply.accountId} not found`)
    return { reply, inputs: await writerInputsOf(ctx, account, reply._id) }
  },
})

/**
 * What Claude reads of a draft (providers/llm `DraftAsk`), and the ground
 * rules it is checked against: the thread and the discussion the writer was
 * shown, the community's rules, and whether the sponsor may be named at the
 * dial's `week`.
 */
export function draftAskOf(
  inputs: WriterInputs,
  reply: Doc<'replies'>,
  read: { draft: string; discussion: DiscussionPost[] | null; week: DisclosureContext['week'] }
): { ask: DraftAsk; disclosure: DisclosureContext } {
  const community = communityOf(inputs, reply)
  const disclosure = disclosureOf(inputs, reply, community, read.week)
  const { account } = inputs
  return {
    disclosure,
    ask: {
      account: accountBriefOf(account),
      platform: account.platform,
      thread: reply.thread,
      google: reply.google ?? null,
      discussion: read.discussion,
      community: community === null ? null : { name: community.name, rules: community.rulesText },
      sponsorName: inputs.sponsorName,
      sponsorPitch: inputs.sponsorPitch,
      affiliationLine: account.affiliationLine,
      sponsor: sponsorPolicy(disclosure),
      memory: inputs.memory,
      draft: read.draft,
    },
  }
}

/** What in a reply text Claude proposed breaks a ground rule (core/disclosure.ts) or the platform's length. */
export function proposedProblems(text: string, ask: DraftAsk, disclosure: DisclosureContext): string[] {
  return [...replyProblems(text, ask.platform), ...disclosureProblems(text, disclosure)]
}

/** The variant a brief recommends by its label, or the draft; null when the label names neither. */
function pickOf(answer: BriefAnswer): DraftBrief['recommended'] | null {
  if (answer.recommended.toLowerCase() === 'draft') return { kind: 'draft' }
  const index = answer.variants.findIndex((variant) => variant.label === answer.recommended)
  return index === -1 ? null : { kind: 'variant', index }
}

/**
 * A brief, asked and checked (`draftChecked`): its variants are asked for
 * again once when one breaks a rule or shows a tell, or when the
 * recommendation names no variant; a recommendation that still names none is
 * refused, since the operator would read a pick that is not there.
 */
export async function briefOf(llm: LlmProvider, ask: DraftAsk, disclosure: DisclosureContext, now: number): Promise<DraftBrief> {
  const labelled = (answer: BriefAnswer, check: (text: string) => string[]) =>
    answer.variants.flatMap((variant) => check(variant.text).map((problem) => `Variant "${variant.label}": ${problem}`))
  const { draft: answer } = await draftChecked(
    (asked) => llm.briefDraft(asked),
    { ...ask, problems: [] },
    {
      problemsOf: (answer: BriefAnswer) => [
        ...labelled(answer, (text) => proposedProblems(text, ask, disclosure)),
        ...(pickOf(answer) === null ? [`Recommend "draft" or one variant's label as written; "${answer.recommended}" is neither.`] : []),
      ],
      tellsOf: (answer: BriefAnswer) => labelled(answer, (text) => writingTells(text, [ask.affiliationLine])),
    }
  )
  const recommended = pickOf(answer)
  if (recommended === null)
    throw refusal(`Claude's brief recommends "${answer.recommended}", which is neither the draft nor one of its variants.`)
  return {
    ...answer,
    variants: answer.variants.map((variant) => ({ ...variant, problems: proposedProblems(variant.text, ask, disclosure) })),
    recommended,
    draft: ask.draft,
    at: now,
  }
}

/**
 * Asks for a brief and keeps it, or keeps why it failed for the operator to
 * read and ask again: a brief never fails the work around it (the writer's
 * draft stays as written).
 */
export async function makeBrief(
  ctx: Pick<ActionCtx, 'runMutation'>,
  llm: LlmProvider,
  replyId: Id<'replies'>,
  asked: { ask: DraftAsk; disclosure: DisclosureContext }
): Promise<'kept' | 'failed'> {
  try {
    const brief = await briefOf(llm, asked.ask, asked.disclosure, Date.now())
    await ctx.runMutation(internal.internal.brief.keep, { replyId, brief })
    return 'kept'
  } catch (caught) {
    await ctx.runMutation(internal.internal.brief.fail, { replyId, error: failureOf(caught).error })
    return 'failed'
  }
}

/** A brief the operator asked for (private/brief.ts `ask`), on the draft as their editor held it. */
export const brief = internalAction({
  args: { replyId: v.id('replies'), draft: v.string() },
  handler: async (ctx, args): Promise<'kept' | 'failed'> => {
    const llm = llmProvider(ctx, asksDeadline(Date.now()))
    try {
      const { reply, inputs } = await ctx.runQuery(internal.internal.brief.draftContext, { replyId: args.replyId })
      const asked = draftAskOf(inputs, reply, { draft: args.draft, discussion: reply.discussion ?? null, week: inputs.week })
      return await makeBrief(ctx, llm, args.replyId, asked)
    } catch (caught) {
      await ctx.runMutation(internal.internal.brief.fail, { replyId: args.replyId, error: failureOf(caught).error })
      return 'failed'
    }
  },
})

export const start = internalMutation({
  args: { replyId: v.id('replies') },
  handler: async (ctx, args) => startBrief(ctx, args.replyId, Date.now()),
})

export const keep = internalMutation({
  args: { replyId: v.id('replies'), brief: draftBriefValidator },
  handler: async (ctx, args) => keepBrief(ctx, args.replyId, args.brief),
})

export const fail = internalMutation({
  args: { replyId: v.id('replies'), error: v.string() },
  handler: async (ctx, args) => failBrief(ctx, args.replyId, args.error, Date.now()),
})
