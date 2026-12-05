import type { RequestAnswer } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import { internalMutation, type MutationCtx } from '../_generated/server'
import { aiAnswerPassView, aiOverviewReaderReady, nextAiAnswerPass, storeAiAnswerPassFailure, storeAiAnswers } from '../core/aiAnswers'
import { passView } from '../core/backlinkList'
import { heldByOtherPass, passBusy } from '../core/googlePasses'
import { askExtensionForWorkspace } from '../core/requests'
import { requireWorkspace } from '../core/workspace'
import { providersMode } from '../lib/env'
import { refusal } from '../lib/errors'
import { mockAiOverviewAnswer } from '../providers/aiAnswers/mock'

/**
 * An AI answer pass (core/aiAnswers.ts, ADR 0015): every AI question asked
 * of the extension as one `read_ai_overview` request, and kept once it
 * answers. Code reads what each AI Overview names, so the pass asks nothing
 * of the session and runs while none listens. A pass that fails says why on
 * the workspace.
 */

/** Why an AI answer pass cannot run in real mode yet (ADR 0015, Consequences). */
const NO_READER = 'The extension cannot read Google’s AI Overview yet: its reader waits on a read of the page signed out.'

/**
 * Starts an AI answer pass: every AI question, asked of the extension now.
 * Refused without questions, while a pass runs, while a backlink pass waits
 * on Google (decision 4), and in real mode until the extension reads AI
 * Overviews. In mock mode the mock's read stands in for the extension's,
 * kept at once.
 */
export async function startAiAnswerPass(ctx: MutationCtx, now: number): Promise<void> {
  const workspace = await requireWorkspace(ctx)
  const questions = workspace.aiQuestions ?? []
  if (questions.length === 0) throw refusal('Save some AI questions first.')
  if (passBusy(await aiAnswerPassView(ctx, workspace, now))) throw refusal('An AI answer pass is already running.')
  if ((await passView(ctx, workspace, now)).kind === 'waiting')
    throw refusal('The backlink pass is reading Google now. Ask again once it is done.')
  if (providersMode() === 'mock') {
    const answer = mockAiOverviewAnswer(questions, { name: workspace.sponsorName, competitors: workspace.sponsorProfile.competitors })
    await storeAiAnswers(ctx, { questions }, answer, { now, mock: true })
    return
  }
  if (!aiOverviewReaderReady()) throw refusal(NO_READER)
  const requestId = await askExtensionForWorkspace(ctx, { kind: 'read_ai_overview', questions }, now)
  await ctx.db.patch(workspace._id, { aiAnswerPass: { kind: 'running', startedAt: now, requestId } })
}

/**
 * The weekly pass (crons.ts), each hour: once a week after the last, with
 * questions saved, and not beside a backlink pass (decision 4). In real mode
 * it waits until the extension reads AI Overviews; a cron refuses nothing.
 */
export const weekly = internalMutation({
  args: {},
  handler: async (ctx) => {
    const workspace = await ctx.db.query('workspaces').first()
    if (workspace === null || (workspace.aiQuestions ?? []).length === 0) return
    if (!aiOverviewReaderReady()) return
    const now = Date.now()
    const view = await aiAnswerPassView(ctx, workspace, now)
    if (passBusy(view) || nextAiAnswerPass(view, now).kind === 'at') return
    if (heldByOtherPass(await passView(ctx, workspace, now), now) !== null) return
    await startAiAnswerPass(ctx, now)
  },
})

/** Starts a pass by hand (`npx convex run internal/aiAnswers:ask`), as Ask now does. */
export const ask = internalMutation({
  args: {},
  handler: async (ctx): Promise<void> => startAiAnswerPass(ctx, Date.now()),
})

/** The extension answered a pass's request: what it read is kept, if the pass still waits on that request. */
export async function aiOverviewsRead(
  ctx: MutationCtx,
  request: Doc<'requests'>,
  answer: Extract<RequestAnswer, { kind: 'read_ai_overview' }>,
  now: number
): Promise<void> {
  if (request.ask.kind !== 'read_ai_overview' || !(await waitsOn(ctx, request._id))) return
  await storeAiAnswers(ctx, request.ask, answer, { now, mock: false })
}

/** The extension's read failed (incognito not allowed, Google's check): the pass waiting on it fails with the extension's words. */
export async function aiOverviewReadFailed(ctx: MutationCtx, request: Doc<'requests'>, error: string, now: number): Promise<void> {
  if (!(await waitsOn(ctx, request._id))) return
  await storeAiAnswerPassFailure(ctx, (await requireWorkspace(ctx))._id, error, now)
}

async function waitsOn(ctx: MutationCtx, requestId: Id<'requests'>): Promise<boolean> {
  const pass = (await requireWorkspace(ctx)).aiAnswerPass
  return pass?.kind === 'running' && pass.requestId === requestId
}
