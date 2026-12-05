import type { TrafficRank } from '@stepradar/shared'
import { z } from 'zod'
import { READER_USER_AGENT } from '../competitors/page'

/**
 * Tranco (tranco-list.eu), a research ranking of the million most visited
 * domains (ADR 0014, decision 3), asked for one domain at a time without a
 * key. It allows one query a second and answers past that with an HTML 429;
 * a domain outside the million has no ranks. Read 2026-12-04.
 */

/** How long Tranco wants between two queries, with room. */
export const TRANCO_GAP_MS = 1_100

const TIMEOUT_MS = 10_000

const answerSchema = z.object({ ranks: z.array(z.object({ date: z.string(), rank: z.number() })) })

/** A domain's rank on Tranco's latest list, or how it was not read. Never throws: a rank not read leaves the backlink's rank unknown. */
export type RankDomain = (domain: string) => Promise<TrafficRank>

/** Tranco asked one domain after another, at least TRANCO_GAP_MS apart, once more after a 429. */
export function trancoRanks(gapMs = TRANCO_GAP_MS): RankDomain {
  let lastAt: number | null = null
  const ask = async (domain: string): Promise<Response | string> => {
    if (lastAt !== null) await sleep(lastAt + gapMs - Date.now())
    try {
      return await fetch(`https://tranco-list.eu/api/ranks/domain/${encodeURIComponent(domain)}`, {
        headers: { 'User-Agent': READER_USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (caught) {
      return caught instanceof Error ? caught.message : String(caught)
    } finally {
      lastAt = Date.now()
    }
  }
  return async (domain) => {
    let response = await ask(domain)
    if (typeof response !== 'string' && response.status === 429) {
      await sleep(2 * gapMs)
      response = await ask(domain)
    }
    if (typeof response === 'string') return { kind: 'unknown', why: `Tranco could not be reached (${response})` }
    if (!response.ok) return { kind: 'unknown', why: `Tranco answered ${response.status}` }
    const parsed = answerSchema.safeParse(await response.json().catch(() => null))
    if (!parsed.success) return { kind: 'unknown', why: 'Tranco answered something Stepradar cannot read' }
    return rankOf(parsed.data.ranks)
  }
}

/** The rank on the latest day Tranco lists, or outside the million when it lists none. */
export function rankOf(ranks: { date: string; rank: number }[]): TrafficRank {
  const latest = [...ranks].sort((a, b) => b.date.localeCompare(a.date))[0]
  return latest === undefined ? { kind: 'outside' } : { kind: 'ranked', rank: latest.rank }
}

function sleep(ms: number): Promise<void> {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve()
}
