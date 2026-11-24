import { DRAFT_CHAT_LIMITS, writingTells, type DraftBrief } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import type { Doc } from '../_generated/dataModel'
import { internalAction, internalMutation, internalQuery } from '../_generated/server'
import { answerTurn, turnsOf } from '../core/draftChat'
import { asksDeadline } from '../core/model'
import { writerInputsOf, type WriterInputs } from '../core/writing'
import { failureOf, refusal } from '../lib/errors'
import { draftChatAnswerValidator } from '../lib/validators'
import { llmProvider, type BriefAnswer, type DraftChatAnswer, type DraftChatAsk } from '../providers/llm'
import { draftAskOf, proposedProblems } from './brief'
import { draftChecked } from './drafting'

/**
 * The draft chat's answers (core/draftChat.ts, ADR 0012): each operator
 * message is one ask of the session, with what the brief reads (the thread,
 * its comments and rules, whether the sponsor may be named, the draft as the
 * editor held it), the brief where one was made, and the turns before. A
 * revised draft keeps the writer's rules: one that breaks a rule or shows a
 * tell is asked for again once, and one still breaking a rule is kept with
 * its problems, which the studio shows in place of Use this draft.
 */

/** A turn that waits, its draft, what the writer reads for the account, and the turns answered before it. */
export const turnContext = internalQuery({
  args: { turnId: v.id('draftChatTurns') },
  handler: async (
    ctx,
    args
  ): Promise<{ turn: Doc<'draftChatTurns'>; reply: Doc<'replies'>; inputs: WriterInputs; before: DraftChatAsk['turns'] }> => {
    const turn = await ctx.db.get(args.turnId)
    if (turn === null) throw new Error(`turn ${args.turnId} not found`)
    const reply = await ctx.db.get(turn.replyId)
    if (reply === null) throw new Error(`reply ${turn.replyId} not found`)
    if (reply.status !== 'draft') throw refusal('This draft no longer waits for you.')
    const account = await ctx.db.get(reply.accountId)
    if (account === null) throw new Error(`account ${reply.accountId} not found`)
    const before = (await turnsOf(ctx, reply._id))
      .filter((earlier) => earlier.askedAt < turn.askedAt)
      .flatMap((earlier) => (earlier.answer.kind === 'answered' ? [{ operator: earlier.message, claude: earlier.answer.message }] : []))
      .slice(-DRAFT_CHAT_LIMITS.turnsRead)
    return { turn, reply, inputs: await writerInputsOf(ctx, account, reply._id), before }
  },
})

/** A kept brief as the chat reads it back: its pick by the variant's label. */
function briefAnswerOf(brief: DraftBrief): BriefAnswer {
  const { recommended, variants } = brief
  const picked = recommended.kind === 'draft' ? 'draft' : variants[recommended.index]?.label
  if (picked === undefined)
    throw new Error(`a brief recommends variant ${recommended.kind === 'variant' ? recommended.index : ''} it does not have`)
  return { ...brief, variants: variants.map(({ label, text }) => ({ label, text })), recommended: picked }
}

/** Claude's answer to one operator message, asked of the session and kept on its turn, or why it could not be. */
export const answer = internalAction({
  args: { turnId: v.id('draftChatTurns') },
  handler: async (ctx, args): Promise<void> => {
    const llm = llmProvider(ctx, asksDeadline(Date.now()))
    try {
      const { turn, reply, inputs, before } = await ctx.runQuery(internal.internal.draftChat.turnContext, args)
      const { ask, disclosure } = draftAskOf(inputs, reply, { draft: turn.draft, discussion: reply.discussion ?? null, week: inputs.week })
      const chatAsk: DraftChatAsk = {
        ...ask,
        brief: reply.brief === undefined ? null : briefAnswerOf(reply.brief),
        turns: before,
        message: turn.message,
        problems: [],
      }
      const { draft: said } = await draftChecked((asked: DraftChatAsk) => llm.chatAboutDraft(asked), chatAsk, {
        problemsOf: (said: DraftChatAnswer) => (said.draft === null ? [] : proposedProblems(said.draft, ask, disclosure)),
        tellsOf: (said: DraftChatAnswer) => (said.draft === null ? [] : writingTells(said.draft, [ask.affiliationLine])),
      })
      await ctx.runMutation(internal.internal.draftChat.keep, {
        turnId: args.turnId,
        answer: {
          kind: 'answered',
          at: Date.now(),
          message: said.message,
          questions: said.questions,
          ...(said.draft === null ? {} : { draft: { text: said.draft, problems: proposedProblems(said.draft, ask, disclosure) } }),
        },
      })
    } catch (caught) {
      await ctx.runMutation(internal.internal.draftChat.keep, {
        turnId: args.turnId,
        answer: { kind: 'failed', at: Date.now(), error: failureOf(caught).error },
      })
    }
  },
})

export const keep = internalMutation({
  args: { turnId: v.id('draftChatTurns'), answer: draftChatAnswerValidator },
  handler: async (ctx, args) => {
    if (args.answer.kind === 'waiting') throw new Error('a turn is kept answered or failed')
    await answerTurn(ctx, args.turnId, args.answer)
  },
})
