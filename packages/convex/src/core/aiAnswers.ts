import { AI_ANSWER_PASS_EVERY_MS, AI_OVERVIEW_PROTOCOL, STEPRADAR_PROTOCOL, namedInAnswer, type RequestAnswer } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { passBusy, runningPassView, type PassView } from './googlePasses'
import { providersMode } from '../lib/env'
import { requireWorkspace } from './workspace'

/**
 * AI answers (ADR 0015): what an AI answer pass keeps of Google's AI
 * Overview for each AI question, read by code for what it names, and the
 * AI answers page's view of them.
 */

type Reader = { db: QueryCtx['db'] }

/**
 * Whether an AI answer pass can read now: in mock mode always, in real mode
 * once Stepradar speaks the protocol whose extension reads AI Overviews
 * (ADR 0015, Consequences).
 */
export function aiOverviewReaderReady(): boolean {
  return providersMode() === 'mock' || STEPRADAR_PROTOCOL >= AI_OVERVIEW_PROTOCOL
}

/** Where the last AI answer pass stands, as the AI answers page says it. */
export type AiAnswerPassView = PassView<Exclude<NonNullable<Doc<'workspaces'>['aiAnswerPass']>, { kind: 'running' }>>

/** The last AI answer pass: none yet, read or failed, or while it runs, read against its request. */
export async function aiAnswerPassView(ctx: Reader, workspace: Doc<'workspaces'>, now: number): Promise<AiAnswerPassView> {
  const pass = workspace.aiAnswerPass
  if (pass === undefined) return { kind: 'none' }
  return pass.kind === 'running' ? runningPassView(ctx, pass, now) : pass
}

/**
 * When the weekly pass asks next: now, or a week after the last one
 * started, read or failed. A pass asks nothing of the session, so a failure
 * waits its week like a read, and Retry asks at once.
 */
export function nextAiAnswerPass(view: AiAnswerPassView, now: number): { kind: 'ask' } | { kind: 'at'; at: number } {
  const weekAfter = (at: number) =>
    now - at >= AI_ANSWER_PASS_EVERY_MS ? { kind: 'ask' as const } : { kind: 'at' as const, at: at + AI_ANSWER_PASS_EVERY_MS }
  switch (view.kind) {
    case 'none':
      return { kind: 'ask' }
    case 'waiting':
    case 'reading':
    case 'stopped':
      return weekAfter(view.startedAt)
    case 'read':
    case 'failed':
      return weekAfter(view.at)
  }
}

/**
 * Keeps what the extension read for each AI question (ADR 0015, decisions 1
 * and 5): an AI Overview with what code reads it naming, or that Google
 * showed none. A question asked that the answer leaves out fails the pass,
 * never reads as no AI Overview.
 */
export async function storeAiAnswers(
  ctx: MutationCtx,
  ask: { questions: readonly string[] },
  answer: Extract<RequestAnswer, { kind: 'read_ai_overview' }>,
  at: { now: number; mock: boolean }
): Promise<{ asked: number; shown: number; named: number }> {
  const workspace = await requireWorkspace(ctx)
  const missing = ask.questions.find((question) => !answer.questions.some((read) => read.question === question))
  if (missing !== undefined) {
    const error = `The extension read no AI Overview for "${missing}", which was asked.`
    await storeAiAnswerPassFailure(ctx, workspace._id, error, at.now)
    return { asked: ask.questions.length, shown: 0, named: 0 }
  }
  let shown = 0
  let named = 0
  for (const read of answer.questions) {
    if (!ask.questions.includes(read.question)) continue
    if (read.overview === null) {
      await ctx.db.insert('aiAnswers', {
        workspaceId: workspace._id,
        question: read.question,
        overview: { kind: 'none' },
        readAt: at.now,
        mock: at.mock,
      })
      continue
    }
    const names = namedInAnswer(read.overview.text, workspace.sponsorName, workspace.sponsorProfile.competitors)
    shown += 1
    if (names.namesSponsor) named += 1
    await ctx.db.insert('aiAnswers', {
      workspaceId: workspace._id,
      question: read.question,
      overview: { kind: 'shown', text: read.overview.text, citations: read.overview.citations, ...names },
      readAt: at.now,
      mock: at.mock,
    })
  }
  const pass = { asked: ask.questions.length, shown, named }
  await ctx.db.patch(workspace._id, { aiAnswerPass: { kind: 'read', at: at.now, ...pass } })
  return pass
}

/** The pass failed (the extension's read, or what it answered), with why, kept on the workspace. */
export async function storeAiAnswerPassFailure(ctx: MutationCtx, workspaceId: Id<'workspaces'>, error: string, now: number): Promise<void> {
  await ctx.db.patch(workspaceId, { aiAnswerPass: { kind: 'failed', at: now, error } })
}

/** How many answers back a question shows: its newest and the one before, so a change since last week reads at a glance. */
const ANSWERS_SHOWN = 2

/**
 * The AI answers page: each AI question saved now with its newest AI answers,
 * newest first, the last pass and when the next asks.
 */
export async function aiAnswersView(ctx: Reader, now: number) {
  const workspace = await requireWorkspace(ctx)
  const questions = workspace.aiQuestions ?? []
  const rows = await Promise.all(
    questions.map(async (question) => {
      const answers = await ctx.db
        .query('aiAnswers')
        .withIndex('by_question', (q) => q.eq('question', question))
        .order('desc')
        .take(ANSWERS_SHOWN)
      return { question, answers: answers.map(({ overview, readAt }) => ({ overview, readAt })) }
    })
  )
  const pass = await aiAnswerPassView(ctx, workspace, now)
  const next = nextAiAnswerPass(pass, now)
  return {
    sponsorName: workspace.sponsorName,
    questions: rows,
    pass,
    busy: passBusy(pass),
    readerReady: aiOverviewReaderReady(),
    nextAt: questions.length === 0 || next.kind === 'ask' ? null : next.at,
  }
}
