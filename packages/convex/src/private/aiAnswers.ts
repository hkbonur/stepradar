import { aiQuestionsProblem, tidySearches } from '@stepradar/shared'
import { v } from 'convex/values'
import { internal } from '../_generated/api'
import { action, internalQuery, mutation, query } from '../_generated/server'
import { aiAnswersView } from '../core/aiAnswers'
import { asksDeadline } from '../core/model'
import { requireWorkspace } from '../core/workspace'
import { refusal } from '../lib/errors'
import { startAiAnswerPass } from '../internal/aiAnswers'
import { addCitedPage, type AddedPage } from '../internal/citedPage'
import { llmProvider } from '../providers/llm'
import { siteProvider } from '../providers/site'

/**
 * The workspace's side of AI answers (ADR 0015) the operator works on the
 * AI answers page: its AI questions, proposed by Claude and saved by the
 * operator, the AI answers read for them, the pages they cite added to the
 * backlinks, and Ask now.
 */

/** The AI questions as the operator wrote them, each kept once (shared `tidySearches`, `aiQuestionsProblem`). Returns how many it kept. */
export const setQuestions = mutation({
  args: { questions: v.array(v.string()) },
  handler: async (ctx, args): Promise<number> => {
    const workspace = await requireWorkspace(ctx)
    const problem = aiQuestionsProblem(args.questions)
    if (problem !== null) throw refusal(problem)
    const questions = tidySearches(args.questions)
    await ctx.db.patch(workspace._id, { aiQuestions: questions })
    return questions.length
  },
})

/** What Claude reads of the workspace to propose its AI questions. */
export const questionsContext = internalQuery({
  args: {},
  handler: async (ctx) => requireWorkspace(ctx),
})

/**
 * Claude's proposal for the AI questions, from the product, its website read
 * once, its profile and the questions saved now. Nothing is stored: the
 * operator edits the proposal and saves it.
 */
export const proposeQuestions = action({
  args: {},
  handler: async (ctx): Promise<{ questions: string[]; siteRead: boolean }> => {
    const llm = llmProvider(ctx, asksDeadline(Date.now()))
    const workspace = await ctx.runQuery(internal.private.aiAnswers.questionsContext, {})
    const site = await siteProvider().read(workspace.sponsorUrl)
    const questions = await llm.proposeAiQuestions({
      sponsorName: workspace.sponsorName,
      sponsorUrl: workspace.sponsorUrl,
      sponsorPitch: workspace.sponsorPitch,
      profile: workspace.sponsorProfile,
      page: site.read ? site.text : null,
      saved: workspace.aiQuestions ?? [],
    })
    return { questions, siteRead: site.read }
  },
})

/** The AI questions with their newest AI answers and the last pass, for the AI answers page (core/aiAnswers.ts), at the studio's clock. */
export const list = query({
  args: { now: v.number() },
  handler: async (ctx, args) => aiAnswersView(ctx, args.now),
})

/** Add to backlinks: a page an AI answer cites, read now and kept on the operator's word (internal/citedPage.ts). */
export const addToBacklinks = action({
  args: { answerId: v.id('aiAnswers'), url: v.string() },
  handler: async (ctx, args): Promise<AddedPage> => addCitedPage(ctx, args, asksDeadline(Date.now())),
})

/** Ask now: an AI answer pass now, as the weekly one runs (internal/aiAnswers.ts `startAiAnswerPass`); Retry on a failed one. */
export const ask = mutation({
  args: {},
  handler: async (ctx): Promise<void> => {
    await startAiAnswerPass(ctx, Date.now())
  },
})
