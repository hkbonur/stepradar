import type { SearchGoogleAsk } from '@stepradar/shared'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { askExtensionForWorkspace } from '../core/requests'
import { providersMode } from '../lib/env'
import type { ReadPage } from '../providers/backlinks'
import { mockGoogleAnswer } from '../providers/backlinks/mock'

/**
 * What a backlink pass (ADR 0014) and a prospect pass (ADR 0020) share:
 * asking the extension to search Google, and reading the results' pages a
 * few at a time for the session, best placed first, until enough are kept,
 * enough were read, or too little time is left to ask. Each pass decides
 * what a page read is and keeps it its own way.
 */

/** How much of the action's time an ask of the session needs before it starts; past it the pass keeps what it read. */
const ASK_ROOM_MS = 2 * 60_000

/** Whether an ask of the session may still start before `asksBy`. */
export function hasAskRoom(asksBy: number): boolean {
  return asksBy - Date.now() >= ASK_ROOM_MS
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

/** A page read whole for the session, with the candidate it was found as. */
export interface PageForAsk<Candidate> {
  candidate: Candidate
  url: string
  html: string
}

/** What keeping a page that fits came to: kept, remembered with why it was not, or left for the next pass. */
export type PageKept<Read> = { kind: 'kept'; read: Read } | { kind: 'read'; read: Read } | { kind: 'later' }

/** What a page the session read is: remembered with what came of it, or one that fits, which `keep` keeps. */
export type PageDecision<Read> = { kind: 'read'; read: Read } | { kind: 'fits'; keep: () => Promise<PageKept<Read>> }

/**
 * The candidates' pages read in order, `perAsk` to an ask of the session,
 * each decided by the pass, until `kept` are kept, `pages` were read, or
 * too little time is left for an ask. One page kept a domain: a second that
 * fits is left unremembered, and the next pass passes over its domain. A
 * page not read for now is left unremembered too, for the next pass.
 */
export async function readInBatches<Candidate extends { url: string; domain: string }, Answer, Read>(
  candidates: readonly Candidate[],
  run: { readPage: ReadPage; asksBy: number; pages: number; perAsk: number; kept: number },
  steps: {
    unreadable: (candidate: Candidate, why: string) => Read
    ask: (batch: PageForAsk<Candidate>[]) => Promise<Answer[]>
    decide: (page: PageForAsk<Candidate>, answer: Answer) => PageDecision<Read>
  }
): Promise<Read[]> {
  const reads: Read[] = []
  const keptDomains = new Set<string>()
  const queue = [...candidates]
  let pagesRead = 0
  while (queue.length > 0 && keptDomains.size < run.kept && pagesRead < run.pages && hasAskRoom(run.asksBy)) {
    const batch: PageForAsk<Candidate>[] = []
    while (batch.length < run.perAsk && pagesRead < run.pages) {
      const candidate = queue.shift()
      if (candidate === undefined) break
      if (keptDomains.has(candidate.domain)) continue
      pagesRead += 1
      const page = await run.readPage(candidate.url)
      if (page.kind === 'not_now') continue
      if (page.kind === 'unreadable') reads.push(steps.unreadable(candidate, `Not read: ${page.why}.`))
      else batch.push({ candidate, url: page.url, html: page.html })
    }
    if (batch.length === 0 || !hasAskRoom(run.asksBy)) break
    const answers = await steps.ask(batch)
    for (const [index, page] of batch.entries()) {
      const answer = answers[index]
      if (answer === undefined) throw new Error(`The session's read of ${page.url} is missing`)
      const decision = steps.decide(page, answer)
      if (decision.kind === 'read') {
        reads.push(decision.read)
        continue
      }
      if (keptDomains.has(page.candidate.domain) || keptDomains.size === run.kept) continue
      const kept = await decision.keep()
      if (kept.kind === 'later') continue
      reads.push(kept.read)
      if (kept.kind === 'kept') keptDomains.add(page.candidate.domain)
    }
  }
  return reads
}
