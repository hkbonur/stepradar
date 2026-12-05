import type { SearchGoogleAsk } from '@stepradar/shared'
import type { Doc, Id } from '../_generated/dataModel'
import type { MutationCtx, QueryCtx } from '../_generated/server'
import { providersMode } from '../lib/env'
import { refusal } from '../lib/errors'
import { mockGoogleAnswer } from '../providers/backlinks/mock'
import { aiAnswerPassView } from './aiAnswers'
import { passView } from './backlinkList'
import { heldByOtherPass, type AnyPassView } from './googlePasses'
import { segmentPassViews } from './prospects'
import { askExtensionForWorkspace } from './requests'

/**
 * Whose turn it is on Google (ADR 0015, decision 4; ADR 0020, decision 3):
 * the backlink pass, the AI answer pass and each segment's prospect pass all
 * read Google from the operator's address through the extension, so one
 * started by hand waits while another waits on Google, and a weekly one
 * waits while another is at work or ran within GOOGLE_PASS_GAP_MS. Each
 * pass names itself, and this module reads the others.
 */

type Reader = { db: QueryCtx['db'] }

/** The passes that read Google, as each names itself. */
export type GooglePass = 'backlinks' | 'ai_answers' | 'prospects'

/** How a refusal names the pass in the way. */
const IN_THE_WAY: Record<GooglePass, string> = {
  backlinks: 'The backlink pass',
  ai_answers: 'The AI answer pass',
  prospects: 'A prospect pass',
}

/** Every pass that reads Google, with where it stands now: one view per segment for prospects. */
async function googlePassViews(ctx: Reader, workspace: Doc<'workspaces'>, now: number): Promise<{ pass: GooglePass; view: AnyPassView }[]> {
  const segments = await segmentPassViews(ctx, workspace._id, now)
  return [
    { pass: 'backlinks', view: await passView(ctx, workspace, now) },
    { pass: 'ai_answers', view: await aiAnswerPassView(ctx, workspace, now) },
    ...segments.map(({ view }) => ({ pass: 'prospects' as const, view })),
  ]
}

/** Refuses a pass started by hand while another pass waits on Google; `then` says when to try again. */
export async function refuseBesideOtherGooglePass(
  ctx: Reader,
  workspace: Doc<'workspaces'>,
  own: GooglePass,
  now: number,
  then: string
): Promise<void> {
  const other = (await googlePassViews(ctx, workspace, now)).find(({ pass, view }) => pass !== own && view.kind === 'waiting')
  if (other !== undefined) throw refusal(`${IN_THE_WAY[other.pass]} is reading Google now. ${then}`)
}

/** Whether another pass keeps a weekly pass from starting now: at work, or within GOOGLE_PASS_GAP_MS (core `heldByOtherPass`). */
export async function heldByOtherGooglePass(ctx: Reader, workspace: Doc<'workspaces'>, own: GooglePass, now: number): Promise<boolean> {
  return (await googlePassViews(ctx, workspace, now)).some(({ pass, view }) => pass !== own && heldByOtherPass(view, now) !== null)
}

/**
 * Asks the extension to search Google; in mock mode the mock's results stand
 * in for its search, answered at once, and `answered` says the caller hears
 * the pass now.
 */
export async function askGoogle(
  ctx: MutationCtx,
  ask: SearchGoogleAsk,
  now: number
): Promise<{ requestId: Id<'requests'>; answered: boolean }> {
  if (providersMode() === 'real')
    return { requestId: await askExtensionForWorkspace(ctx, { kind: 'search_google', ...ask }, now), answered: false }
  const requestId = await ctx.db.insert('requests', {
    ask: { kind: 'search_google', ...ask },
    status: { kind: 'answered', at: now, answer: mockGoogleAnswer(ask.queries) },
    createdAt: now,
  })
  return { requestId, answered: true }
}
