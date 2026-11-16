import { asksSomething, isThreadSource, namesSponsor, roundupOf } from '@stepradar/shared'
import type { Doc } from '../_generated/dataModel'
import type { QueryCtx } from '../_generated/server'
import type { BasisThread } from '../lib/validators'
import { matchedPillar, type PlannerRoundup } from './planner'
import { workspaceOf } from './workspace'

/**
 * What worked in the account's niche, as the planner draws on it (shared
 * what-worked.ts): the round-up the questions make among the threads the
 * researcher found and nobody used yet. A thread that names the sponsor is
 * one to answer, never to draw a post from: a round-up the dial leaves
 * without the sponsor could not answer it.
 */

type Reader = { db: QueryCtx['db'] }

export async function nicheRoundup(ctx: Reader, account: Doc<'accounts'>): Promise<PlannerRoundup | null> {
  const { sponsorName } = await workspaceOf(ctx, account)
  const threads = (
    await ctx.db
      .query('signals')
      .withIndex('by_account_status', (q) => q.eq('accountId', account._id).eq('status', 'new'))
      .collect()
  ).filter((signal) => isThreadSource(signal.source) && !namesSponsor(`${signal.title}\n${signal.summary}`, sponsorName))
  // A round-up is about a pillar its questions name; a question found by the niche alone names none.
  const asked = threads.flatMap((signal) => {
    const pillar = asksSomething(signal.title) ? matchedPillar(signal.topics, account.pillars) : null
    return pillar === null ? [] : [{ signal, pillar, score: signal.score }]
  })
  const roundup = roundupOf(asked)
  if (roundup === null) return null
  return { kind: 'roundup', pillar: roundup.pillar, questions: roundup.questions.map(({ signal }) => threadOf(signal)) }
}

/** A signal as a post keeps the thread it is drawn from. */
function threadOf(signal: Doc<'signals'>): BasisThread {
  return { signalId: signal._id, title: signal.title, summary: signal.summary, url: signal.url }
}
