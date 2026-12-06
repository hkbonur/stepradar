import type { SearchGoogleAsk } from '@stepradar/shared'
import type { Id } from '../_generated/dataModel'
import type { MutationCtx } from '../_generated/server'
import { askExtensionForWorkspace } from '../core/requests'
import { providersMode } from '../lib/env'
import { allSettledOrThrow } from '../lib/promises'
import type { ReadPage } from '../providers/backlinks'
import { mockGoogleAnswer } from '../providers/backlinks/mock'

/**
 * What a backlink pass (ADR 0014) and a prospect pass (ADR 0020) share:
 * asking the extension to search Google, and reading the results' pages a
 * few at a time for the session, best placed first, until enough are kept,
 * enough were read, or too little time is left to ask. Each pass decides
 * what a page read is and keeps it its own way, and says how many asks run
 * at once (ADR 0021, decision 8).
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

/** What a page the session read is: remembered with what came of it, or one that fits, with what the pass keeps it from. */
export type PageDecision<Read, Fit> = { kind: 'read'; read: Read } | { kind: 'fits'; fit: Fit }

/** What a pass does with its pages: each is its own to say. */
interface PassSteps<Candidate, Answer, Read, Fit, Chosen> {
  unreadable: (candidate: Candidate, why: string) => Read
  ask: (batch: PageForAsk<Candidate>[]) => Promise<Answer[]>
  decide: (page: PageForAsk<Candidate>, answer: Answer) => PageDecision<Read, Fit>
  /**
   * A round's pages that fit, in the order read, as the pass keeps them: in
   * its order, each with what it adds, or judged out and remembered. A pass
   * that judges nothing keeps them as read (`inOrderRead`).
   */
  choose: (fits: Fit[]) => Promise<PageDecision<Read, Chosen>[]>
  keep: (fit: Chosen) => Promise<PageKept<Read>>
}

/** What a pass that judges nothing chooses: every page that fits, in the order read. */
export async function inOrderRead<Fit>(fits: Fit[]): Promise<PageDecision<never, Fit>[]> {
  return fits.map((fit) => ({ kind: 'fits', fit }))
}

/**
 * The candidates' pages read in rounds, `atOnce` asks of the session to a
 * round and `perAsk` pages to an ask, each page decided by the pass, until
 * `kept` are kept, `pages` were read, or too little time is left for an
 * ask. A round's pages that fit are kept `atOnce` at a time, in the order
 * the pass chooses. One page kept a domain: a second that fits is left
 * unremembered, and the next pass passes over its domain. A page not read
 * for now is left unremembered too, for the next pass.
 */
export async function readInBatches<
  Candidate extends { url: string; domain: string },
  Answer,
  Read,
  Fit,
  Chosen extends { page: PageForAsk<Candidate> },
>(
  candidates: readonly Candidate[],
  run: { readPage: ReadPage; asksBy: number; pages: number; perAsk: number; atOnce: number; kept: number },
  steps: PassSteps<Candidate, Answer, Read, Fit, Chosen>
): Promise<Read[]> {
  const reads: Read[] = []
  const keptDomains = new Set<string>()
  const queue = [...candidates]
  let pagesRead = 0
  while (queue.length > 0 && keptDomains.size < run.kept && pagesRead < run.pages && hasAskRoom(run.asksBy)) {
    const round: PageForAsk<Candidate>[] = []
    while (round.length < run.perAsk * run.atOnce && pagesRead < run.pages) {
      const candidate = queue.shift()
      if (candidate === undefined) break
      if (keptDomains.has(candidate.domain)) continue
      pagesRead += 1
      const page = await run.readPage(candidate.url)
      if (page.kind === 'not_now') continue
      if (page.kind === 'unreadable') reads.push(steps.unreadable(candidate, `Not read: ${page.why}.`))
      else round.push({ candidate, url: page.url, html: page.html })
    }
    if (round.length === 0 || !hasAskRoom(run.asksBy)) break
    const fits = fitsOf(await decideRound(round, run.perAsk, steps), reads)
    const chosen = fits.length === 0 ? [] : fitsOf(await steps.choose(fits), reads)
    reads.push(...(await keepInTurns(chosen, keptDomains, run, steps.keep)))
  }
  return reads
}

/** A round's pages asked of the session, `perAsk` to an ask and every ask at once, each page then decided by the pass. */
async function decideRound<Candidate, Answer, Read, Fit>(
  round: PageForAsk<Candidate>[],
  perAsk: number,
  steps: Pick<PassSteps<Candidate, Answer, Read, Fit, unknown>, 'ask' | 'decide'>
): Promise<PageDecision<Read, Fit>[]> {
  const batches: PageForAsk<Candidate>[][] = []
  for (let start = 0; start < round.length; start += perAsk) batches.push(round.slice(start, start + perAsk))
  const answered = await allSettledOrThrow(batches.map((batch) => steps.ask(batch)))
  return batches.flatMap((batch, at) =>
    batch.map((page, index) => {
      const answer = answered[at]?.[index]
      if (answer === undefined) throw new Error(`The session's read of ${page.url} is missing`)
      return steps.decide(page, answer)
    })
  )
}

/** The decisions' pages that fit, in their order; what the others came to is remembered in `reads`. */
function fitsOf<Read, Fit>(decisions: PageDecision<Read, Fit>[], reads: Read[]): Fit[] {
  return decisions.flatMap((decision) => {
    if (decision.kind === 'fits') return [decision.fit]
    reads.push(decision.read)
    return []
  })
}

/**
 * Keeps the pages that fit in their order, `atOnce` at a time and one per
 * domain, until `kept` domains are; what each came to, but the ones left
 * for the next pass. Adds each kept page's domain to `keptDomains`.
 */
async function keepInTurns<Candidate extends { domain: string }, Read, Fit extends { page: PageForAsk<Candidate> }>(
  fits: Fit[],
  keptDomains: Set<string>,
  run: { atOnce: number; kept: number },
  keep: (fit: Fit) => Promise<PageKept<Read>>
): Promise<Read[]> {
  const reads: Read[] = []
  const domainOf = (fit: Fit) => fit.page.candidate.domain
  let waiting = fits
  while (keptDomains.size < run.kept) {
    waiting = waiting.filter((fit) => !keptDomains.has(domainOf(fit)))
    const turn: Fit[] = []
    for (const fit of waiting) {
      if (turn.length === Math.min(run.atOnce, run.kept - keptDomains.size)) break
      if (!turn.some((other) => domainOf(other) === domainOf(fit))) turn.push(fit)
    }
    if (turn.length === 0) break
    waiting = waiting.filter((fit) => !turn.includes(fit))
    for (const [index, kept] of (await allSettledOrThrow(turn.map((fit) => keep(fit)))).entries()) {
      const fit = turn[index]
      if (fit === undefined || kept.kind === 'later') continue
      reads.push(kept.read)
      if (kept.kind === 'kept') keptDomains.add(domainOf(fit))
    }
  }
  return reads
}
